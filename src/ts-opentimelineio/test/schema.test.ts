import { expect, spyOn, test } from "bun:test";
import {
  Box2d,
  V2d,
  SerializableCollection,
  TypeRegistry,
  SerializableObject,
  SerializableObjectWithMetadata,
  Clip,
  Color,
  Track,
  Gap,
  Transition,
  Marker,
  ImageSequenceReference,
  MissingFramePolicy,
  MissingReference,
  Stack,
  RationalTime as Time,
  TimeRange,
  Outcome,
  ErrorStatus,
  UnknownSchema,
  serialize_json_to_string,
  deserialize_json_from_string,
  flatten_stack,
  track_trimmed_to_range,
  CORE_VERSION_MAP,
  isCoreRelease,
  Effect,
  Item,
} from "../src/index.js";

function isolateRegistry() {
  // @ts-expect-error Only tests construct a registry outside the singleton.
  const registry = new TypeRegistry();
  return spyOn(TypeRegistry, "instance").mockReturnValue(registry);
}

test("Clip.1 and Marker.2 migration and downgrade", () => {
  const clip = Clip.from_json_string(
    '{"OTIO_SCHEMA":"Clip.1","media_reference":null}',
  ) as Clip;
  expect(clip.media_reference()).toBeInstanceOf(MissingReference);
  expect(
    JSON.parse(clip.to_json_string(undefined, CORE_VERSION_MAP["0.14.0"]))
      .media_reference.OTIO_SCHEMA,
  ).toBe("MissingReference.1");
  const marker = Marker.from_json_string(
    '{"OTIO_SCHEMA":"Marker.1","range":{"OTIO_SCHEMA":"TimeRange.1","start_time":{"OTIO_SCHEMA":"RationalTime.1","rate":1,"value":0},"duration":{"OTIO_SCHEMA":"RationalTime.1","rate":1,"value":0}},"color":"Orange","extra":42}',
  ) as Marker;
  expect(marker.color()?.equals(Color.orange)).toBe(true);
  expect(marker.dynamic_fields().extra).toBe(42);
  expect(
    JSON.parse(marker.to_json_string(undefined, { Marker: 2 })).color,
  ).toBe("ORANGE");
});
test("unknown schemas and forward references retain data and object identity", () => {
  const data = {
    OTIO_SCHEMA: "SerializableCollection.1",
    children: [
      { OTIO_SCHEMA: "SerializableObjectRef.1", id: "item" },
      {
        OTIO_SCHEMA: "Example.Unregistered.7",
        OTIO_REF_ID: "item",
        name: "original",
        metadata: { hello: "world" },
      },
    ],
  };
  const collection = deserialize_json_from_string(JSON.stringify(data));
  expect(collection).toBeInstanceOf(SerializableCollection);
  if (!(collection instanceof SerializableCollection))
    throw new Error("expected collection");
  const [ref, obj] = collection.children();
  if (!obj) throw new Error("missing referenced object");
  expect(ref).toBe(obj);
  expect(obj).toBeInstanceOf(UnknownSchema);
  expect((obj as UnknownSchema).original_schema_name()).toBe(
    "Example.Unregistered",
  );
  expect(JSON.parse(obj.to_json_string())).toEqual({
    OTIO_SCHEMA: "Example.Unregistered.7",
    name: "original",
    metadata: { hello: "world" },
  });
});
test(
  "object cycles, malformed documents and registry errors",
  () => {
    const status = new ErrorStatus();
    const item = new SerializableObject();
    item.dynamic_fields().self = item;
    expect(item.to_json_string(status)).toBe("");
    expect(status.outcome).toBe(Outcome.OBJECT_CYCLE);
    for (const [doc, outcome] of [
      [{ OTIO_SCHEMA: "NoVersion" }, Outcome.MALFORMED_SCHEMA],
      [{ OTIO_SCHEMA: "Clip.100" }, Outcome.SCHEMA_VERSION_UNSUPPORTED],
      [{ OTIO_SCHEMA: "Timeline.1", tracks: null }, Outcome.TYPE_MISMATCH],
      [{ OTIO_SCHEMA: "TimeRange.1" }, Outcome.KEY_NOT_FOUND],
      [
        { OTIO_SCHEMA: "SerializableObjectRef.1", id: "gone" },
        Outcome.UNRESOLVED_OBJECT_REFERENCE,
      ],
    ] as const) {
      expect(deserialize_json_from_string(JSON.stringify(doc), status)).toBe(
        null,
      );
      expect(status.outcome).toBe(outcome);
    }
    using instance = isolateRegistry();
    const registry = instance();
    expect(registry.type_version_map().Marker).toBe(3);
    expect(
      registry.register_type(
        "Example.Custom",
        2,
        () => new SerializableObject(),
      ),
    ).toBe(true);
    expect(
      registry.register_upgrade_function("Example.Custom", 2, (f) => {
        f.upgraded = true;
      }),
    ).toBe(true);
    const custom = registry.instance_from_schema("Example.Custom", 1, {})!;
    expect(custom.schema_version()).toBe(2);
    expect(custom.dynamic_fields().upgraded).toBe(true);
  },
  { repeats: 1 },
);
test("compact writer, native field order and numeric metadata", () => {
  expect(
    new SerializableObjectWithMetadata().to_json_string(undefined, null, 0),
  ).toBe(
    '{"OTIO_SCHEMA":"SerializableObjectWithMetadata.1","metadata":{},"name":""}',
  );
  const metadata = {
    int: 9007199254740993n,
    float: NaN,
    text: "NaN",
    label: "Infinity",
    strings: ["001", "s", "s123"],
  };
  expect(
    deserialize_json_from_string(serialize_json_to_string(metadata)),
  ).toEqual(metadata);
});
test("parenting and media bounds", () => {
  const track = new Track(),
    stack = new Stack();
  stack.append_child(track);
  const bounds = new Box2d(new V2d(-1, -1), new V2d(2, 2));
  const media = new MissingReference(
    "",
    new TimeRange(100, 25, 24),
    {},
    bounds,
  );
  const clip = new Clip("A", media);
  track.append_child(clip);
  expect(track.append_child(clip)).toBe(false);
  expect(track.append_child(stack)).toBe(false);
  expect(stack.find_children()).toEqual([track, clip]);
  expect(stack.available_image_bounds()).toEqual(bounds);
  expect(track.set_children([new Gap(new Time(10, 24))])).toBe(true);
  expect(clip.parent()).toBe(null);
  const color = Color.orange;
  clip.set_color(color);
  color.set_r(0);
  expect(clip.color()?.r()).toBe(1);
});
test("image sequence offsets, padding and presentation times", () => {
  const seq = new ImageSequenceReference(
    "plates",
    "p.",
    ".exr",
    -2,
    2,
    24,
    4,
    MissingFramePolicy.hold,
    new TimeRange(48, 8, 24),
  );
  expect(seq.target_url_for_image_number(0)).toBe("plates/p.-0002.exr");
  expect(seq.target_url_for_image_number(3)).toBe("plates/p.0004.exr");
  expect(
    seq.presentation_time_for_image_number(2).equals(new Time(52, 24)),
  ).toBe(true);
  expect(seq.frame_for_time(new Time(51, 24))).toBe(1);
  expect(seq.clone()?.number_of_images_in_sequence()).toBe(4);
  expect(seq.target_url_for_image_number(4)).toBe("");
});
test("flatten normalized tracks and trim with source offsets", () => {
  const under = new Track(),
    over = new Track(),
    stack = new Stack();
  const a = new Clip("A", null, new TimeRange(100, 15, 24));
  under.set_children([a, new Clip("B", null, new TimeRange(200, 15, 24))]);
  over.append_child(new Clip("C", null, new TimeRange(300, 15, 24)));
  stack.set_children([under, over]);
  const flat = flatten_stack(stack)!;
  expect(flat.children().map((c) => c.name())).toEqual(["C", "B"]);
  expect(flat.duration().value()).toBe(30);
  const cropped = track_trimmed_to_range(under, new TimeRange(10, 12, 24))!;
  expect(
    cropped
      .find_clips()
      .map((c) => [
        c.trimmed_range().start_time().value(),
        c.duration().value(),
      ]),
  ).toEqual([
    [110, 5],
    [200, 7],
  ]);
  expect(a.duration().value()).toBe(15);
  const t = new Transition("dissolve", "", new Time(2, 24), new Time(3, 24));
  under.insert_child(1, t);
  expect(a.visible_range().duration().value()).toBe(18);
  expect(under.range_of_child(t).start_time().value()).toBe(13);
});

test(
  "clone returns the receiver's concrete class or reports a type mismatch",
  () => {
    class Take extends Clip {
      take() {
        return 7;
      }
    }
    class RegisteredTake extends Take {
      static override readonly Schema = { name: "Review.Take", version: 1 };
    }
    using instance = isolateRegistry();
    const registry = instance();
    expect(
      registry.register_type("Review.Take", 1, () => new RegisteredTake()),
    ).toBe(true);
    const status = new ErrorStatus();
    expect(new Clip().clone(status)).toBeInstanceOf(Clip);
    expect(new RegisteredTake().clone(status)?.take()).toBe(7);
    expect(status.outcome).toBe(Outcome.OK);
    expect(new Take().clone(status)).toBeNull();
    expect(status.outcome).toBe(Outcome.TYPE_MISMATCH);
  },
  { repeats: 1 },
);

test("built-in schema descriptors are immutable and release keys can be narrowed", () => {
  expect(Reflect.set(Clip.Schema, "version", 1)).toBe(false);
  expect(Reflect.set(Clip, "Schema", { name: "Clip", version: 1 })).toBe(false);
  expect(JSON.parse(new Clip().to_json_string()).OTIO_SCHEMA).toBe("Clip.2");
  expect(isCoreRelease("0.19.0")).toBe(false);
  expect(isCoreRelease("toString")).toBe(false);
  expect(isCoreRelease("0.19.0.dev1")).toBe(true);
  expect(ErrorStatus.outcome_to_string(Outcome.OBJECT_CYCLE)).toBe(
    "unknown/illegal ErrorStatus::Outcome code",
  );
});

test("registry restoration retains validated elements in owned, dense arrays", () => {
  const registry = TypeRegistry.instance();
  const effect = new Effect(),
    marker = new Marker(),
    child = new Clip();
  const effects: unknown[] = [effect],
    markers: unknown[] = [marker],
    children: unknown[] = [child];
  const item = registry.instance_from_schema("Item", 1, { effects, markers });
  const collection = registry.instance_from_schema(
    "SerializableCollection",
    1,
    { children },
  );
  if (
    !(item instanceof Item) ||
    !(collection instanceof SerializableCollection)
  )
    throw new Error("construction failed");
  effects[0] = markers[0] = children[0] = "changed";
  expect(item.effects()[0]).toBe(effect);
  expect(item.markers()[0]).toBe(marker);
  expect(collection.children()[0]).toBe(child);
  for (const [schema, field] of [
    ["Item", "effects"],
    ["Item", "markers"],
    ["SerializableCollection", "children"],
  ] as const) {
    const status = new ErrorStatus();
    expect(
      registry.instance_from_schema(
        schema,
        1,
        { [field]: Array<unknown>(1) },
        status,
      ),
    ).toBeNull();
    expect(status.outcome).toBe(Outcome.TYPE_MISMATCH);
  }
});

test(
  "schema versions round trip within the native integer range",
  () => {
    using instance = isolateRegistry();
    const registry = instance(),
      status = new ErrorStatus();
    const name = "Review.Dotted.Schema";
    const factory = () => new SerializableObject();
    for (const version of [1.5, -1, NaN, Infinity, 2147483648]) {
      expect(registry.register_type(name, version, factory)).toBe(false);
      expect(
        registry.register_type_from_existing_type(
          name,
          version,
          "Clip",
          status,
        ),
      ).toBe(false);
      expect(
        registry.register_upgrade_function("Clip", version, () => {}),
      ).toBe(false);
      expect(
        registry.register_downgrade_function("Clip", version, () => {}),
      ).toBe(false);
      expect(
        registry.instance_from_schema(name, version, {}, status),
      ).toBeNull();
      expect(status.outcome).toBe(Outcome.SCHEMA_VERSION_UNSUPPORTED);
      expect(new UnknownSchema(name, version).to_json_string(status)).toBe("");
    }
    expect(registry.register_type(name, 2147483647, factory)).toBe(true);
    const object = registry.instance_from_schema(name, 2147483647, {});
    const copy = object?.clone(status);
    expect(copy?.schema_name()).toBe(name);
    expect(copy?.schema_version()).toBe(2147483647);
    expect(
      SerializableObject.from_json_string(
        '{"OTIO_SCHEMA":"Review.Unknown.2147483648"}',
        status,
      ),
    ).toBeNull();
    expect(status.outcome).toBe(Outcome.SCHEMA_VERSION_UNSUPPORTED);
    const zero = SerializableObject.from_json_string(
      '{"OTIO_SCHEMA":"Review.Unknown.0"}',
      status,
    );
    expect(zero?.to_json_string(undefined, null, 0)).toBe(
      '{"OTIO_SCHEMA":"Review.Unknown.0"}',
    );
  },
  { repeats: 1 },
);

test("an invalid JavaScript schema version sets the error status", () => {
  const registry = TypeRegistry.instance();
  const status = new ErrorStatus();
  const object = registry.instance_from_schema(
    "Clip",
    // @ts-expect-error JavaScript callers can supply a symbol as the version.
    Symbol("version"),
    {},
    status,
  );
  expect(object).toBeNull();
  expect(status.outcome).toBe(Outcome.SCHEMA_VERSION_UNSUPPORTED);
});

test("nested clips convert source times and ranges through trimmed tracks", () => {
  const stack = new Stack();
  const left = new Track();
  const right = new Track();
  const source = new Clip("source", null, new TimeRange(100, 24, 24));
  const target = new Clip("target", null, new TimeRange(200, 24, 24));
  left.set_children([new Gap(new Time(10, 24)), source]);
  right.set_children([new Gap(new Time(3, 24)), target]);
  left.set_source_range(new TimeRange(5, 24, 24));
  right.set_source_range(new TimeRange(2, 24, 24));
  stack.set_children([left, right]);

  // Source frame 106 is frame 16 on the left track and frame 11 on the stack.
  const status = new ErrorStatus();
  expect(source.transformed_time(new Time(106, 24), stack, status)).toEqual(
    new Time(11, 24),
  );
  expect(
    source.transformed_time_range(new TimeRange(106, 2, 24), target, status),
  ).toEqual(new TimeRange(210, 2, 24));
  expect(target.transformed_time(new Time(210, 24), source, status)).toEqual(
    new Time(106, 24),
  );
  expect(status.outcome).toBe(Outcome.OK);
});
