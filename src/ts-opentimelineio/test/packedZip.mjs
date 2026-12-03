// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

let fetchCalls = 0;
globalThis.fetch = async () => {
  ++fetchCalls;
  throw new Error("Unexpected fetch during a local ZIP round trip");
};
if (process.argv[2] === "fallback") {
  globalThis.CompressionStream = undefined;
  globalThis.DecompressionStream = undefined;
}

const { bundle, Clip, ErrorStatus, ExternalReference, Timeline, Track } =
  await import("timeline-ts");
const timeline = new Timeline();
const track = new Track();
track.append_child(new Clip("shot", new ExternalReference("shot.mov")));
timeline.tracks().append_child(track);

const bytes = Buffer.from([0, 127, 128, 255]);
writeFileSync("shot.mov", bytes);
const status = new ErrorStatus();
assert.equal(
  await bundle.write_otioz(timeline, "shot.otioz", {}, status),
  true,
  status.details,
);
const result = await bundle.read_otioz(
  "shot.otioz",
  { extract_path: "out" },
  status,
);
assert.ok(result instanceof Timeline, status.details);
assert.equal(
  result.find_clips()[0].media_reference().target_url(),
  "media/shot.mov",
);
assert.deepEqual(readFileSync("out/media/shot.mov"), bytes);
// The previous codec caught a failed fetch and decoded the data URI itself.
assert.equal(
  fetchCalls,
  0,
  "Import and local ZIP operations must run without fetch",
);
