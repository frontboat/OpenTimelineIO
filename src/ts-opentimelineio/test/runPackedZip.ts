// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scratch = mkdtempSync(join(tmpdir(), "timeline-ts-pack-"));
try {
  const filename = execFileSync(
    "npm",
    ["pack", "--ignore-scripts", "--silent", "--pack-destination", scratch],
    { cwd: join(import.meta.dirname, ".."), encoding: "utf8" },
  ).trim();
  const modules = join(scratch, "node_modules");
  const archive = new Bun.Archive(
    await Bun.file(join(scratch, filename)).arrayBuffer(),
  );
  await archive.extract(modules);
  renameSync(join(modules, "package"), join(modules, "timeline-ts"));

  const consumer = join(scratch, "packedZip.mjs");
  copyFileSync(join(import.meta.dirname, "packedZip.mjs"), consumer);
  for (const runtime of ["node", "bun"]) {
    for (const mode of ["default", "fallback"]) {
      const cwd = join(scratch, runtime + "-" + mode);
      mkdirSync(cwd);
      execFileSync(runtime, [consumer, mode], { cwd, stdio: "inherit" });
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
