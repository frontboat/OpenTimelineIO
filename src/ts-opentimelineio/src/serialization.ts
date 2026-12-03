/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Adapted the OpenTimelineIO C++ serialization, schema registry, and migration logic for timeline-ts.
 */

import { readFileSync, writeFileSync } from "node:fs";
import * as S from "./schema.js";
import { RationalTime, TimeRange, TimeTransform } from "./opentime.js";
import { V2d, Box2d, Color } from "./color.js";
import { ErrorStatus, Outcome, report } from "./errorStatus.js";
import { parse, stringify, WireDouble } from "./json.js";
type Dict = S.AnyDictionary;
type Transform = (fields: Dict) => void;
type SchemaVersion = number & { readonly __schemaVersion: unique symbol };
type Entry = {
    name: string;
    version: SchemaVersion;
    create: () => S.SerializableObject;
    up: Map<number, Transform>;
    down: Map<number, Transform>;
};
class CodecError extends Error {
    constructor(
        readonly outcome: Outcome,
        message: string,
    ) {
        super(message);
    }
}
function fail(code: Outcome, message: string): never {
    throw new CodecError(code, message);
}
const plain = (value: unknown): value is Dict =>
    value !== null &&
    typeof value === "object" &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
function number(value: unknown) {
    if (typeof value === "bigint") return Number(value);
    return typeof value === "number" ? value : fail(Outcome.TYPE_MISMATCH, "expected number");
}
function typed<T>(value: unknown, cls: S.Class<T>) {
    return value instanceof cls ? value : fail(Outcome.TYPE_MISMATCH, "expected " + cls.name);
}
function array<T>(value: unknown, cls: S.Class<T>): T[] {
    if (!Array.isArray(value)) fail(Outcome.TYPE_MISMATCH, "expected array");
    const result: T[] = [];
    for (let i = 0; i < value.length; ++i) {
        if (!Object.hasOwn(value, i)) fail(Outcome.TYPE_MISMATCH, "missing array element " + i);
        result.push(typed(value[i], cls));
    }
    return result;
}
const imageFrameFields = new Set(["start_frame", "frame_step", "frame_zero_padding"]);
function imageFrameInteger(value: unknown, field: string) {
    // The C++ reader reads a 64-bit integer. ImageSequenceReference stores the low 32 bits.
    if (typeof value === "number" && Number.isSafeInteger(value)) return value | 0;
    if (typeof value === "bigint" && value >= -(1n << 63n) && value < 1n << 63n)
        return Number(BigInt.asIntN(32, value));
    return fail(Outcome.TYPE_MISMATCH, "expected integer for " + field);
}

// The version at the end of a schema tag must fit in a native int.
function validSchemaVersion(version: unknown): version is SchemaVersion {
    return typeof version === "number" && Number.isInteger(version) && version >= 0 && version <= 0x7fffffff;
}
function requireSchemaVersion(name: string, version: unknown): asserts version is SchemaVersion {
    if (!validSchemaVersion(version)) fail(Outcome.SCHEMA_VERSION_UNSUPPORTED, name + "." + version);
}
function knownColor(name: string) {
    const colors = [
        Color.pink,
        Color.red,
        Color.orange,
        Color.yellow,
        Color.green,
        Color.cyan,
        Color.blue,
        Color.purple,
        Color.magenta,
        Color.black,
        Color.white,
        Color.transparent,
    ];
    return colors.find((c) => c.name().toUpperCase() === name.toUpperCase());
}

const typeRecords = new WeakMap<S.SerializableObject, { name: string; version: number }>();
export function schemaOf(object: S.SerializableObject) {
    return typeRecords.get(object) ?? (object.constructor as typeof S.SerializableObject).Schema;
}
export class TypeRegistry {
    static #instance: TypeRegistry;
    static instance() {
        return (this.#instance ??= new TypeRegistry());
    }
    private readonly entries = new Map<string, Entry>();
    private constructor() {
        for (const cls of [
            S.SerializableObject,
            S.SerializableObjectWithMetadata,
            S.Effect,
            S.TimeEffect,
            S.FreezeFrame,
            S.LinearTimeWarp,
            S.Marker,
            S.Composable,
            S.Item,
            S.Transition,
            S.Gap,
            S.Clip,
            S.Composition,
            S.Stack,
            S.Track,
            S.Timeline,
            S.MediaReference,
            S.GeneratorReference,
            S.ExternalReference,
            S.MissingReference,
            S.ImageSequenceReference,
            S.SerializableCollection,
        ])
            this.register_type(cls.Schema.name, cls.Schema.version, () => new cls());
        this.register_type("UnknownSchema", 1, () => new S.UnknownSchema("UnknownSchema", 1));
        this.register_type_from_existing_type("Filler", 1, "Gap");
        this.register_type_from_existing_type("Sequence", 1, "Track");
        this.register_type_from_existing_type("SerializeableCollection", 1, "SerializableCollection");
        this.register_upgrade_function("Marker", 2, (f) => {
            f.marked_range = f.range;
            delete f.range;
        });
        this.register_upgrade_function("Marker", 3, (f) => {
            if (typeof f.color === "string") f.color = knownColor(f.color) ?? new Color(1, 1, 1, 1, f.color);
        });
        this.register_upgrade_function("Clip", 2, (f) => {
            f.media_references = { DEFAULT_MEDIA: f.media_reference ?? new S.MissingReference() };
            f.active_media_reference_key = S.Clip.default_media_key;
            delete f.media_reference;
        });
        this.register_downgrade_function("Clip", 2, (f) => {
            f.media_reference = (f.media_references as Dict)[String(f.active_media_reference_key)];
            delete f.media_references;
            delete f.active_media_reference_key;
        });
        this.register_downgrade_function("Marker", 3, (f) => {
            if (f.color instanceof Color && f.color.name())
                f.color = knownColor(f.color.name())?.name().toUpperCase() ?? f.color.name();
        });
    }
    register_type(name: string, version: number, create: () => S.SerializableObject) {
        if (!validSchemaVersion(version) || this.entries.has(name)) return false;
        this.entries.set(name, { name, version, create, up: new Map(), down: new Map() });
        return true;
    }
    register_type_from_existing_type(name: string, version: number, existing: string, status?: ErrorStatus) {
        if (!validSchemaVersion(version)) return report(status, Outcome.SCHEMA_VERSION_UNSUPPORTED, name);
        const entry = this.entries.get(existing);
        if (!entry) return report(status, Outcome.SCHEMA_NOT_REGISTERED);
        if (this.entries.has(name)) return report(status, Outcome.SCHEMA_ALREADY_REGISTERED);
        this.entries.set(name, { ...entry, up: new Map(), down: new Map() });
        return true;
    }
    register_upgrade_function(name: string, version: number, fn: Transform) {
        const map = this.entries.get(name)?.up;
        if (!map || !validSchemaVersion(version) || map.has(version)) return false;
        map.set(version, fn);
        return true;
    }
    register_downgrade_function(name: string, version: number, fn: Transform) {
        const map = this.entries.get(name)?.down;
        if (!map || !validSchemaVersion(version) || map.has(version)) return false;
        map.set(version, fn);
        return true;
    }
    type_version_map(result: S.SchemaVersionMap = {}) {
        for (const entry of this.entries.values()) result[entry.name] = entry.version;
        return result;
    }
    set_type_record(object: S.SerializableObject, name: string, status?: ErrorStatus) {
        const entry = this.entries.get(name);
        if (!entry) return report(status, Outcome.SCHEMA_NOT_REGISTERED, name);
        typeRecords.set(object, entry);
        return true;
    }
    allocate(name: string, version: number) {
        requireSchemaVersion(name, version);
        const entry = this.entries.get(name);
        if (!entry) return new S.UnknownSchema(name, version);
        if (version > entry.version) fail(Outcome.SCHEMA_VERSION_UNSUPPORTED, name + "." + version);
        const obj = entry.create();
        typeRecords.set(obj, entry);
        return obj;
    }
    downgrade(name: string, version: number, target: number, fields: Dict) {
        requireSchemaVersion(name, version);
        if (!validSchemaVersion(target) || target > version)
            fail(Outcome.SCHEMA_VERSION_UNSUPPORTED, name);
        for (let v = version; v > target; --v) {
            const fn = this.entries.get(name)?.down.get(v);
            if (!fn) fail(Outcome.SCHEMA_VERSION_UNSUPPORTED, name + "." + target);
            fn(fields);
        }
    }
    instance_from_schema(name: string, version: number, fields: Dict, status?: ErrorStatus) {
        try {
            return this.construct(name, version, { ...fields });
        } catch (e) {
            if (!(e instanceof CodecError)) throw e;
            report(status, e.outcome, e.message);
            return null;
        }
    }
    construct(
        name: string,
        version: number,
        fields: Dict,
        obj = this.allocate(name, version),
    ): S.SerializableObject {
        requireSchemaVersion(name, version);
        const entry = this.entries.get(name);
        if (!entry) {
            Object.assign(obj.dynamic_fields(), fields);
            return obj;
        }
        if (version > entry.version) fail(Outcome.SCHEMA_VERSION_UNSUPPORTED, name + "." + version);
        for (const v of [...entry.up.keys()].sort((a, b) => a - b))
            if (v > version && v <= entry.version) entry.up.get(v)!(fields);
        restoreFields(obj, fields);
        return obj;
    }
}

const optionalFields = new Set([
    "metadata",
    "name",
    "available_range",
    "available_image_bounds",
    "source_range",
    "effects",
    "markers",
    "color",
    "enabled",
    "comment",
    "global_start_time",
]);
function restoreFields(obj: S.SerializableObject, fields: Dict) {
    // Private properties hold the stored schema fields. Parent pointers and dynamic fields use separate storage.
    for (const key of Object.keys(obj).filter((k) => k.startsWith("_"))) {
        const name = key.slice(1);
        if (!Object.hasOwn(fields, name)) {
            if (!optionalFields.has(name)) fail(Outcome.KEY_NOT_FOUND, obj.schema_name() + "." + name);
            continue;
        }
        const initial: unknown = Reflect.get(obj, key);
        let value = fields[name] === null && typeof initial === "string" ? "" : fields[name];
        if (obj instanceof S.ImageSequenceReference && imageFrameFields.has(name)) {
            Reflect.set(obj, key, imageFrameInteger(value, name));
        } else if (name === "children" && obj instanceof S.Composition) {
            if (!obj.set_children(array(value, S.Composable))) fail(Outcome.CHILD_ALREADY_PARENTED, name);
        } else {
            switch (name) {
                case "children":
                    value = array(value, S.SerializableObject);
                    break;
                case "effects":
                    value = array(value, S.Effect);
                    break;
                case "markers":
                    value = array(value, S.Marker);
                    break;
                case "tracks":
                    typed(value, S.Stack);
                    break;
                case "source_range":
                case "available_range":
                    if (value !== null) typed(value, TimeRange);
                    break;
                case "marked_range":
                    typed(value, TimeRange);
                    break;
                case "in_offset":
                case "out_offset":
                    typed(value, RationalTime);
                    break;
                case "global_start_time":
                    if (value !== null) typed(value, RationalTime);
                    break;
                case "available_image_bounds":
                    if (value !== null) typed(value, Box2d);
                    break;
                case "color":
                    if (value !== null) typed(value, Color);
                    break;
                case "media_references":
                    if (!plain(value)) fail(Outcome.TYPE_MISMATCH, name);
                    for (const ref of Object.values(value)) typed(ref, S.MediaReference);
                    value = Object.assign(Object.create(null), value);
                    break;
                case "metadata":
                case "parameters":
                    if (!plain(value)) fail(Outcome.TYPE_MISMATCH, name);
                    break;
                case "missing_frame_policy":
                    if (value !== "error" && value !== "hold" && value !== "black")
                        fail(Outcome.JSON_PARSE_ERROR, "Unknown missing_frame_policy: " + String(value));
                    value = S.MissingFramePolicy[value];
                    break;
                default:
                    if (typeof value !== typeof initial) fail(Outcome.TYPE_MISMATCH, name);
            }
            Reflect.set(obj, key, value);
        }
        delete fields[name];
    }
    Object.assign(obj.dynamic_fields(), fields);
}

function decode(document: unknown): unknown {
    const definitions = new Map<string, Dict>();
    const objects = new Map<Dict, S.SerializableObject>();
    const valueSchemas = new Set([
        "RationalTime.1",
        "TimeRange.1",
        "TimeTransform.1",
        "Color.1",
        "V2d.1",
        "Box2d.1",
        "SerializableObjectRef.1",
    ]);
    function index(value: unknown) {
        if (Array.isArray(value)) {
            value.forEach(index);
            return;
        }
        if (!plain(value)) return;
        if (
            typeof value.OTIO_SCHEMA === "string" &&
            !valueSchemas.has(value.OTIO_SCHEMA) &&
            Object.hasOwn(value, "OTIO_REF_ID")
        ) {
            if (typeof value.OTIO_REF_ID !== "string") fail(Outcome.TYPE_MISMATCH, "OTIO_REF_ID");
            if (definitions.has(value.OTIO_REF_ID))
                fail(Outcome.DUPLICATE_OBJECT_REFERENCE, value.OTIO_REF_ID);
            definitions.set(value.OTIO_REF_ID, value);
        }
        Object.values(value).forEach(index);
    }
    function read(raw: unknown): unknown {
        if (raw instanceof WireDouble) return raw.value;
        if (Array.isArray(raw)) return raw.map(read);
        if (!plain(raw)) return raw;
        if (!Object.hasOwn(raw, "OTIO_SCHEMA"))
            return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, read(v)]));
        const cached = objects.get(raw);
        if (cached) return cached;
        const label = raw.OTIO_SCHEMA;
        const match = typeof label === "string" && /^(.+)\.(\d+)$/.exec(label);
        if (!match) fail(Outcome.MALFORMED_SCHEMA, String(label));
        const field = (key: string) => {
            if (!Object.hasOwn(raw, key)) fail(Outcome.KEY_NOT_FOUND, key);
            return read(raw[key]);
        };
        switch (label) {
            case "SerializableObjectRef.1": {
                const id = field("id");
                if (typeof id !== "string") fail(Outcome.TYPE_MISMATCH, "id");
                const target = definitions.get(id);
                if (!target) fail(Outcome.UNRESOLVED_OBJECT_REFERENCE, id);
                return read(target);
            }
            case "RationalTime.1":
                return new RationalTime(number(field("value")), number(field("rate")));
            case "TimeRange.1":
                return new TimeRange(
                    typed(field("start_time"), RationalTime),
                    typed(field("duration"), RationalTime),
                );
            case "TimeTransform.1":
                return new TimeTransform(
                    typed(field("offset"), RationalTime),
                    number(field("scale")),
                    number(field("rate")),
                );
            case "V2d.1":
                return new V2d(number(field("x")), number(field("y")));
            case "Box2d.1":
                return new Box2d(typed(field("min"), V2d), typed(field("max"), V2d));
            case "Color.1": {
                const name = field("name");
                if (typeof name !== "string") fail(Outcome.TYPE_MISMATCH, "name");
                return new Color(
                    number(field("r")),
                    number(field("g")),
                    number(field("b")),
                    number(field("a")),
                    name,
                );
            }
        }
        const registry = TypeRegistry.instance(),
            name = match[1]!,
            version = Number(match[2]);
        const obj = registry.allocate(name, version);
        objects.set(raw, obj);
        const fields: Dict = Object.create(null);
        for (const [k, v] of Object.entries(raw)) {
            if (k === "OTIO_SCHEMA" || k === "OTIO_REF_ID") continue;
            if (obj instanceof S.ImageSequenceReference && imageFrameFields.has(k) && v instanceof WireDouble)
                fail(Outcome.TYPE_MISMATCH, "expected integer for " + k);
            fields[k] = read(v);
        }
        return registry.construct(name, version, fields, obj);
    }
    index(document);
    return read(document);
}
// Match the field order of the C++ write_to methods. Write parent fields first.
const writeOrder = new Map<string, string[]>([
    ["Clip", ["media_references", "active_media_reference_key"]],
    ["Composition", ["children"]],
    ["Effect", ["effect_name", "enabled"]],
    ["ExternalReference", ["target_url"]],
    ["GeneratorReference", ["generator_kind", "parameters"]],
    [
        "ImageSequenceReference",
        [
            "target_url_base",
            "name_prefix",
            "name_suffix",
            "start_frame",
            "frame_step",
            "rate",
            "frame_zero_padding",
            "missing_frame_policy",
        ],
    ],
    ["Item", ["source_range", "effects", "markers", "enabled", "color"]],
    ["LinearTimeWarp", ["time_scalar"]],
    ["Marker", ["color", "marked_range", "comment"]],
    ["MediaReference", ["available_range", "available_image_bounds"]],
    ["SerializableCollection", ["children"]],
    ["SerializableObjectWithMetadata", ["metadata", "name"]],
    ["Timeline", ["global_start_time", "tracks"]],
    ["Track", ["kind"]],
    ["Transition", ["in_offset", "out_offset", "transition_type", "enabled"]],
]);
function storedFields(object: S.SerializableObject) {
    const keys = new Set(
        Object.keys(object)
            .filter((k) => k.startsWith("_"))
            .map((k) => k.slice(1)),
    );
    const order: string[] = [];
    let cls = object.constructor as typeof S.SerializableObject;
    while (cls.Schema) {
        if (Object.hasOwn(cls, "Schema")) order.unshift(...(writeOrder.get(cls.Schema.name) ?? []));
        cls = Object.getPrototypeOf(cls);
    }
    return [...order.filter((k) => keys.delete(k)), ...keys];
}
function encode(
    value: unknown,
    active: Set<object>,
    targets?: S.SchemaVersionMap | null,
    preserveMath = false,
): unknown {
    if (
        preserveMath &&
        (value instanceof RationalTime ||
            value instanceof TimeRange ||
            value instanceof TimeTransform ||
            value instanceof Color)
    )
        return value;
    if (value === null || ["string", "number", "bigint", "boolean"].includes(typeof value)) return value;
    if (typeof value !== "object" || !value) fail(Outcome.TYPE_MISMATCH, "unsupported metadata value");
    if (active.has(value)) fail(Outcome.OBJECT_CYCLE, "cyclic OTIO value");
    active.add(value);
    const next = (v: unknown) => encode(v, active, targets, preserveMath);
    let result: unknown;
    if (Array.isArray(value)) result = value.map(next);
    else {
        let label: string | undefined;
        let fields: Dict;
        if (value instanceof S.SerializableObject) {
            const unknown = value instanceof S.UnknownSchema;
            const name = unknown ? value.original_schema_name() : value.schema_name();
            const version = unknown ? value.original_schema_version() : value.schema_version();
            requireSchemaVersion(name, version);
            let target: number = version;
            if (!unknown && targets && Object.hasOwn(targets, name)) {
                const requested = targets[name];
                requireSchemaVersion(name, requested);
                target = Math.min(requested, version);
            }
            fields = { ...value.dynamic_fields() };
            for (const key of storedFields(value)) fields[key] = Reflect.get(value, "_" + key);
            if (value instanceof S.ImageSequenceReference)
                fields.missing_frame_policy = S.MissingFramePolicy[value.missing_frame_policy()];
            if (target !== version) TypeRegistry.instance().downgrade(name, version, target, fields);
            label = name + "." + target;
        } else if (value instanceof RationalTime) {
            label = "RationalTime.1";
            fields = { rate: value.rate(), value: value.value() };
        } else if (value instanceof TimeRange) {
            label = "TimeRange.1";
            fields = { duration: value.duration(), start_time: value.start_time() };
        } else if (value instanceof TimeTransform) {
            label = "TimeTransform.1";
            fields = { offset: value.offset(), rate: value.rate(), scale: value.scale() };
        } else if (value instanceof V2d) {
            label = "V2d.1";
            fields = { x: value.x, y: value.y };
        } else if (value instanceof Box2d) {
            label = "Box2d.1";
            fields = { min: value.min, max: value.max };
        } else if (value instanceof Color) {
            label = "Color.1";
            fields = { r: value.r(), g: value.g(), b: value.b(), a: value.a(), name: value.name() };
        } else if (plain(value))
            fields = Object.fromEntries(
                Object.keys(value)
                    .sort()
                    .map((key) => [key, value[key]]),
            );
        else fail(Outcome.TYPE_MISMATCH, "unsupported metadata object");
        result = Object.fromEntries([
            ...(label ? [["OTIO_SCHEMA", label]] : []),
            ...Object.entries(fields).map(([k, v]) => [k, next(v)]),
        ]);
    }
    active.delete(value);
    return result;
}
export function serialize_json_to_string(
    value: unknown,
    targets?: S.SchemaVersionMap | null,
    status?: ErrorStatus,
    indent = 4,
) {
    report(status, Outcome.OK);
    try {
        return stringify(encode(value, new Set(), targets), indent);
    } catch (e) {
        if (!(e instanceof CodecError)) throw e;
        report(status, e.outcome, e.message);
        return "";
    }
}
export function serialize_json_to_file(
    value: unknown,
    path: string,
    targets?: S.SchemaVersionMap | null,
    status?: ErrorStatus,
    indent = 4,
) {
    const json = serialize_json_to_string(value, targets, status, indent);
    if (!json) return false;
    try {
        writeFileSync(path, json);
        return true;
    } catch (e) {
        return report(status, Outcome.FILE_WRITE_FAILED, String(e));
    }
}
export function deserialize_json_from_string(input: string, status?: ErrorStatus): unknown {
    report(status, Outcome.OK);
    try {
        return decode(parse(input, true));
    } catch (e) {
        if (!(e instanceof CodecError || e instanceof SyntaxError)) throw e;
        report(status, e instanceof CodecError ? e.outcome : Outcome.JSON_PARSE_ERROR, e.message);
        return null;
    }
}
export function deserialize_json_from_file(path: string, status?: ErrorStatus): unknown {
    let text: string;
    try {
        text = readFileSync(path, "utf8");
    } catch (e) {
        report(status, Outcome.FILE_OPEN_FAILED, String(e));
        return null;
    }
    return deserialize_json_from_string(text, status);
}

function sameConcreteType<T extends S.SerializableObject>(value: unknown, original: T): value is T {
    return (
        value instanceof S.SerializableObject &&
        Object.getPrototypeOf(value) === Object.getPrototypeOf(original)
    );
}

export function cloneObject<T extends S.SerializableObject>(object: T, status?: ErrorStatus): T | null {
    report(status, Outcome.OK);
    try {
        const copy = decode(encode(object, new Set()));
        if (!sameConcreteType(copy, object))
            fail(Outcome.TYPE_MISMATCH, "schema factory did not recreate " + object.constructor.name);
        return copy;
    } catch (e) {
        if (!(e instanceof CodecError)) throw e;
        report(status, e.outcome, e.message);
        return null;
    }
}

export function objectsEquivalent(a: S.SerializableObject, b: S.SerializableObject) {
    function equal(left: unknown, right: unknown): boolean {
        if (left instanceof RationalTime) return right instanceof RationalTime && left.equals(right);
        if (left instanceof TimeRange) return right instanceof TimeRange && left.equals(right);
        if (left instanceof TimeTransform) return right instanceof TimeTransform && left.equals(right);
        if (left instanceof Color) return right instanceof Color && left.equals(right);
        if (Array.isArray(left))
            return (
                Array.isArray(right) &&
                left.length === right.length &&
                left.every((v, i) => equal(v, right[i]))
            );
        if (plain(left))
            return (
                plain(right) &&
                Object.keys(left).length === Object.keys(right).length &&
                Object.keys(left).every((k) => Object.hasOwn(right, k) && equal(left[k], right[k]))
            );
        return left === right;
    }
    try {
        return equal(encode(a, new Set(), null, true), encode(b, new Set(), null, true));
    } catch (e) {
        if (!(e instanceof CodecError)) throw e;
        return false;
    }
}
