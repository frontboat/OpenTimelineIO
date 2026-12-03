/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Ported the OpenTimelineIO C++ serializable objects, effects, markers, and media references to TypeScript for timeline-ts.
 */

import { defineSchema, type SchemaDescriptor } from "./schemaDescriptor.js";
import { RationalTime, TimeRange, TimeTransform } from "./opentime.js";
import { Color, Box2d, V2d } from "./color.js";
import { ErrorStatus, Outcome, report, is_error } from "./errorStatus.js";
import {
    objectsEquivalent,
    schemaOf,
    cloneObject,
    serialize_json_to_string,
    serialize_json_to_file,
    deserialize_json_from_string,
    deserialize_json_from_file,
} from "./serialization.js";

export type AnyDictionary = Record<string, unknown>;
export type AnyVector = unknown[];
// Copy nested metadata containers and mutable geometry, as C++ does.
// Keep references to the original schema objects.
function copyMetadata(dict: AnyDictionary): AnyDictionary {
    const seen = new Map<object, unknown>();
    function copy(value: unknown): unknown {
        if (value === null || typeof value !== "object") return value;
        if (seen.has(value)) return seen.get(value);
        if (value instanceof Color) return new Color(value);
        if (value instanceof V2d) return new V2d(value.x, value.y);
        if (value instanceof Box2d) return value.copy();
        if (Array.isArray(value)) {
            const result: unknown[] = [];
            seen.set(value, result);
            for (const entry of value) result.push(copy(entry));
            return result;
        }
        if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
            return value;
        const result: AnyDictionary = Object.create(null);
        seen.set(value, result);
        for (const [key, entry] of Object.entries(value)) result[key] = copy(entry);
        return result;
    }
    return copy(dict) as AnyDictionary;
}
export type SchemaVersionMap = Record<string, number>;
export type Class<T> = abstract new (...args: never[]) => T;

export class SerializableObject {
    declare static readonly Schema: SchemaDescriptor;
    static {
        defineSchema(this, "SerializableObject", 1);
    }
    #extra: AnyDictionary = Object.create(null);
    dynamic_fields() {
        return this.#extra;
    }
    schema_name(): string {
        return schemaOf(this).name;
    }
    schema_version(): number {
        return schemaOf(this).version;
    }
    is_unknown_schema() {
        return false;
    }
    to_json_string(status?: ErrorStatus, targets?: SchemaVersionMap | null, indent = 4): string {
        return serialize_json_to_string(this, targets, status, indent);
    }
    to_json_file(path: string, status?: ErrorStatus, targets?: SchemaVersionMap | null, indent = 4): boolean {
        return serialize_json_to_file(this, path, targets, status, indent);
    }
    static from_json_string(input: string, status?: ErrorStatus): SerializableObject | null {
        return objectResult(deserialize_json_from_string(input, status), status);
    }
    static from_json_file(path: string, status?: ErrorStatus): SerializableObject | null {
        return objectResult(deserialize_json_from_file(path, status), status);
    }
    clone(status?: ErrorStatus): this | null {
        return cloneObject(this, status);
    }
    is_equivalent_to(other: SerializableObject): boolean {
        return objectsEquivalent(this, other);
    }
}
function objectResult(value: unknown, status?: ErrorStatus) {
    if (value instanceof SerializableObject) return value;
    if (!is_error(status)) report(status, Outcome.TYPE_MISMATCH);
    return null;
}
export class UnknownSchema extends SerializableObject {
    static {
        defineSchema(this, "UnknownSchema", 1);
    }

    constructor(
        private readonly originalName: string,
        private readonly originalVersion: number,
    ) {
        super();
    }
    original_schema_name() {
        return this.originalName;
    }
    original_schema_version() {
        return this.originalVersion;
    }
    data() {
        return copyMetadata(this.dynamic_fields());
    }
    override is_unknown_schema() {
        return true;
    }
}
export class SerializableObjectWithMetadata extends SerializableObject {
    static {
        defineSchema(this, "SerializableObjectWithMetadata", 1);
    }

    constructor(
        private _name = "",
        private _metadata: AnyDictionary = {},
    ) {
        super();
        this._metadata = copyMetadata(_metadata);
    }
    name() {
        return this._name;
    }
    set_name(name: string) {
        this._name = name;
    }
    metadata() {
        return this._metadata;
    }
}
export class Effect extends SerializableObjectWithMetadata {
    static {
        defineSchema(this, "Effect", 1);
    }

    constructor(
        name = "",
        private _effect_name = "",
        metadata: AnyDictionary = {},
        private _enabled = true,
    ) {
        super(name, metadata);
    }
    effect_name() {
        return this._effect_name;
    }
    set_effect_name(value: string) {
        this._effect_name = value;
    }
    enabled() {
        return this._enabled;
    }
    set_enabled(value: boolean) {
        this._enabled = value;
    }
}
export class TimeEffect extends Effect {
    static {
        defineSchema(this, "TimeEffect", 1);
    }
}
export class LinearTimeWarp extends TimeEffect {
    static {
        defineSchema(this, "LinearTimeWarp", 1);
    }

    constructor(
        name = "",
        effect_name = "",
        private _time_scalar = 1,
        metadata: AnyDictionary = {},
    ) {
        super(name, effect_name, metadata);
    }
    time_scalar() {
        return this._time_scalar;
    }
    set_time_scalar(value: number) {
        this._time_scalar = value;
    }
}
export class FreezeFrame extends LinearTimeWarp {
    static {
        defineSchema(this, "FreezeFrame", 1);
    }

    constructor(name = "", metadata: AnyDictionary = {}) {
        super(name, "FreezeFrame", 0, metadata);
    }
}
export class Marker extends SerializableObjectWithMetadata {
    static {
        defineSchema(this, "Marker", 3);
    }

    constructor(
        name = "",
        private _marked_range = new TimeRange(),
        private _color: Color | null = Color.green,
        metadata: AnyDictionary = {},
        private _comment = "",
    ) {
        super(name, metadata);
        this.set_color(_color);
    }
    marked_range() {
        return this._marked_range;
    }
    set_marked_range(value: TimeRange) {
        this._marked_range = value;
    }
    color() {
        return this._color && new Color(this._color);
    }
    set_color(value: Color | null) {
        this._color = value && new Color(value);
    }
    comment() {
        return this._comment;
    }
    set_comment(value: string) {
        this._comment = value;
    }
}
export class MediaReference extends SerializableObjectWithMetadata {
    static {
        defineSchema(this, "MediaReference", 1);
    }

    constructor(
        name = "",
        private _available_range: TimeRange | null = null,
        metadata: AnyDictionary = {},
        private _available_image_bounds: Box2d | null = null,
    ) {
        super(name, metadata);
        this.set_available_image_bounds(_available_image_bounds);
    }
    available_range() {
        return this._available_range;
    }
    set_available_range(value: TimeRange | null) {
        this._available_range = value;
    }
    available_image_bounds() {
        return this._available_image_bounds?.copy() ?? null;
    }
    set_available_image_bounds(value: Box2d | null) {
        this._available_image_bounds = value?.copy() ?? null;
    }
    is_missing_reference() {
        return false;
    }
}
export class MissingReference extends MediaReference {
    static {
        defineSchema(this, "MissingReference", 1);
    }
    override is_missing_reference() {
        return true;
    }
}
export class ExternalReference extends MediaReference {
    static {
        defineSchema(this, "ExternalReference", 1);
    }

    constructor(
        private _target_url = "",
        range: TimeRange | null = null,
        metadata: AnyDictionary = {},
        bounds: Box2d | null = null,
    ) {
        super("", range, metadata, bounds);
    }
    target_url() {
        return this._target_url;
    }
    set_target_url(value: string) {
        this._target_url = value;
    }
}
export class GeneratorReference extends MediaReference {
    static {
        defineSchema(this, "GeneratorReference", 1);
    }

    constructor(
        name = "",
        private _generator_kind = "",
        range: TimeRange | null = null,
        private _parameters: AnyDictionary = {},
        metadata: AnyDictionary = {},
        bounds: Box2d | null = null,
    ) {
        super(name, range, metadata, bounds);
        this._parameters = copyMetadata(_parameters);
    }
    generator_kind() {
        return this._generator_kind;
    }
    set_generator_kind(value: string) {
        this._generator_kind = value;
    }
    parameters() {
        return this._parameters;
    }
}
export enum MissingFramePolicy {
    error,
    hold,
    black,
}
export class ImageSequenceReference extends MediaReference {
    static {
        defineSchema(this, "ImageSequenceReference", 1);
    }

    static readonly MissingFramePolicy = MissingFramePolicy;
    constructor(
        private _target_url_base = "",
        private _name_prefix = "",
        private _name_suffix = "",
        private _start_frame = 1,
        private _frame_step = 1,
        private _rate = 1,
        private _frame_zero_padding = 0,
        private _missing_frame_policy = MissingFramePolicy.error,
        range: TimeRange | null = null,
        metadata: AnyDictionary = {},
        bounds: Box2d | null = null,
    ) {
        super("", range, metadata, bounds);
    }
    end_frame() {
        const range = this.available_range();
        return range ? this._start_frame + range.duration().to_frames(this._rate) - 1 : this._start_frame;
    }
    number_of_images_in_sequence() {
        return (
            this.available_range()
                ?.duration()
                .to_frames(this._rate / this._frame_step) ?? 0
        );
    }
    frame_for_time(time: RationalTime, status?: ErrorStatus) {
        const range = this.available_range();
        if (!range?.contains(time)) {
            report(status, Outcome.INVALID_TIME_RANGE);
            return 0;
        }
        report(status, Outcome.OK);
        return this._start_frame + time.subtract(range.start_time()).to_frames(this._rate);
    }
    target_url_for_image_number(index: number, status?: ErrorStatus) {
        if (this._rate === 0) {
            report(status, Outcome.ILLEGAL_INDEX, "Zero rate sequence has no frames.");
            return "";
        }
        if (!this.available_range()?.duration().value()) {
            report(status, Outcome.ILLEGAL_INDEX, "Zero duration sequences has no frames.");
            return "";
        }
        if (index >= this.number_of_images_in_sequence()) {
            report(status, Outcome.ILLEGAL_INDEX);
            return "";
        }
        const frame = this._start_frame + index * this._frame_step;
        const slash = this._target_url_base && !this._target_url_base.endsWith("/") ? "/" : "";
        report(status, Outcome.OK);
        return (
            this._target_url_base +
            slash +
            this._name_prefix +
            (frame < 0 ? "-" : "") +
            String(Math.abs(frame)).padStart(this._frame_zero_padding, "0") +
            this._name_suffix
        );
    }
    presentation_time_for_image_number(index: number, status?: ErrorStatus) {
        const range = this.available_range();
        if (!range || index >= this.number_of_images_in_sequence()) {
            report(status, Outcome.ILLEGAL_INDEX);
            return new RationalTime();
        }
        return new TimeTransform(range.start_time(), index).applied_to(
            new RationalTime(this._frame_step, this._rate),
        );
    }
    target_url_base() {
        return this._target_url_base;
    }
    set_target_url_base(value: string) {
        this._target_url_base = value;
    }
    name_prefix() {
        return this._name_prefix;
    }
    set_name_prefix(value: string) {
        this._name_prefix = value;
    }
    name_suffix() {
        return this._name_suffix;
    }
    set_name_suffix(value: string) {
        this._name_suffix = value;
    }
    start_frame() {
        return this._start_frame;
    }
    set_start_frame(value: number) {
        this._start_frame = value;
    }
    frame_step() {
        return this._frame_step;
    }
    set_frame_step(value: number) {
        this._frame_step = value;
    }
    rate() {
        return this._rate;
    }
    set_rate(value: number) {
        this._rate = value;
    }
    frame_zero_padding() {
        return this._frame_zero_padding;
    }
    set_frame_zero_padding(value: number) {
        this._frame_zero_padding = value;
    }
    missing_frame_policy() {
        return this._missing_frame_policy;
    }
    set_missing_frame_policy(value: MissingFramePolicy) {
        this._missing_frame_policy = value;
    }
}
