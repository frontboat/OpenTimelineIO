// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";

const entry = "./time-consumer.mjs";
const { metafile } = await Bun.build({
  entrypoints: [entry],
  files: {
    [entry]: 'export { RationalTime } from "timeline-ts";',
  },
  target: "node",
  minify: true,
  metafile: true,
});

assert.ok(metafile);
const [bundle] = Object.values(metafile.outputs);
assert.ok(bundle);
const modules = Object.entries(bundle.inputs)
  .filter(([, input]) => input.bytesInOutput > 0)
  .map(([path]) => path.replaceAll("\\", "/"));

assert.ok(modules.some((path) => path.endsWith("/opentime.js")));
assert.deepEqual(
  modules.filter(
    (path) =>
      path.includes("@zip.js/") ||
      path.endsWith("/zipCore.js") ||
      path.endsWith("/schema.js"),
  ),
  [],
  "A time-only bundle must exclude ZIP and timeline schemas",
);
