// SPDX-License-Identifier: Apache-2.0
// Copyright Contributors to the OpenTimelineIO project

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const build = join(root, "build-parity");

function run(command: string, args: string[], env = process.env) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run("cmake", [
  "-S",
  "test/native",
  "-B",
  build,
  "-DCMAKE_BUILD_TYPE=Release",
  "-DOTIO_AUTOMATIC_SUBMODULES=OFF",
]);
run("cmake", [
  "--build",
  build,
  "--config",
  "Release",
  "--target",
  "otio_reference",
  "--parallel",
  "4",
]);
const oracle = readFileSync(
  join(build, "reference-Release.txt"),
  "utf8",
).trim();
run(process.execPath, ["test", ...process.argv.slice(2)], {
  ...process.env,
  OTIO_CPP_REFERENCE: oracle,
});
