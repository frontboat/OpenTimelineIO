# timeline-ts

Read, write, and edit editorial timelines in TypeScript. This package is an independent port of the OpenTimelineIO 0.19.0 C++ libraries, including OpenTime. It ships JavaScript ES modules and TypeScript declarations. [Upstream project](https://github.com/AcademySoftwareFoundation/OpenTimelineIO)

## Create a timeline

This example uses 48 frames of source media, starting at frame 100. At 24 frames per second, the clip lasts two seconds and starts at frame zero on the track.

```ts
import { Clip, TimeRange, Timeline, Track } from "timeline-ts";

const timeline = new Timeline("Assembly");
const picture = new Track("Picture");
const shot = new Clip("Opening shot", null, new TimeRange(100, 48, 24));
picture.append_child(shot);
timeline.tracks().append_child(picture);

timeline.duration().to_timecode(); // "00:00:02:00"
timeline.range_of_child(shot).start_time().value(); // 0
timeline.to_json_file("assembly.otio");
```

## API conventions

Constructors, getters, and setters use the C++ names and argument order. JavaScript manages object lifetimes. To use OpenTime on its own, import from `timeline-ts/opentime`.

| Task                       | TypeScript API                                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Calculate or compare times | Use `add`, `subtract`, and `negate` for arithmetic. Use `equals`, `lt`, `lte`, `gt`, and `gte` for comparisons.                                                                |
| Find clips                 | Pass a class to the search method, as in `timeline.find_children(Clip)`.                                                                                                       |
| Edit a composition         | Use `append_child`, `set_child`, or `remove_child`. The `algo` module provides timeline edits such as `slice` and `fill`.                                                      |
| Flatten or trim tracks     | `flatten_stack` and `track_trimmed_to_range` each return an independent track on success.                                                                                      |
| Read a file                | `SerializableObject.from_json_file` returns a schema object or `null`. Pass an `ErrorStatus` for error details. The low-level deserializers return the decoded value directly. |
| Read metadata              | Dictionaries use JavaScript records. Vectors use arrays. Large 64-bit integers use `bigint`.                                                                                   |
| Read or write a bundle     | The `bundle` module supports OTIO directories and ZIP64 archives on Bun and Node.js. Both `read_otioz` and `write_otioz` stream media. Use `await` with either function.       |

## Build and pack

Start in the repository root.

```sh
cd src/ts-opentimelineio
bun install --frozen-lockfile
bun run build
```

From the package directory, run `npm pack` to rebuild the package and create a local tarball. The tarball includes the zip.js code for OTIO archives and its license. It has no runtime package dependencies.

## Run the tests

From the package directory, run `bun test --check` to type-check and run the TypeScript tests. Run `bun run check` to check the source, tests, and public type declarations.

To compare the port with this fork’s C++ implementation, initialize the native dependencies once. Then run the comparison suite.

```sh
git -C ../.. submodule update --init -- src/deps/Imath src/deps/minizip-ng src/deps/rapidjson
bun run test:parity
```

The suite compares upgraded documents, timeline durations, and clip ranges for all 13 sample timelines in `tests/sample_data`. It compares decoded values, so JSON whitespace and number formatting can differ. It also checks OpenTime conversions. Each implementation reads an archive that the other writes. The edit tests include cases from `tests/test_editAlgorithm.cpp`.

For the optional ZIP64 test, set `OTIO_TEST_ZIP64=1` before you run the tests. The test writes and reads a media file larger than 4 GiB. It then removes its temporary files.

Publishing from the package directory runs the type checks and C++ comparison suite. When publishing a prebuilt tarball, run `bun run prepublishOnly` before packing it. Bun skips lifecycle scripts when it publishes a tarball.
