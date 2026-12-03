import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import {
  Clip,
  Track,
  Timeline,
  ExternalReference,
  ImageSequenceReference,
  MissingFramePolicy,
  ErrorStatus,
  Outcome,
  bundle,
  TimeRange,
} from "../src/index.js";

test("bundles preserve media, paths and source timelines across directory and ZIP round trips", async () => {
  const root = mkdtempSync(join(tmpdir(), "otio-ts-"));
  try {
    const timeline = new Timeline(),
      track = new Track();
    const path = "media clip.mov",
      payload = Buffer.from([1, 3, 5, 7]);
    writeFileSync(join(root, path), payload);
    const reference = new ExternalReference(path, new TimeRange(0, 10, 24));
    track.append_child(new Clip("example", reference));
    timeline.tracks().append_child(track);
    const status = new ErrorStatus(),
      options = { relative_media_base_dir: root };
    const dir = join(root, "example.otiod"),
      zip = join(root, "example.otioz");
    const timelinePath = join(root, "source.otio");
    expect(timeline.to_json_file(timelinePath)).toBe(true);
    expect(
      bundle.write_otiod(timeline, dir, options, status),
      status.details,
    ).toBe(true);
    expect(bundle.dry_run(timeline, options)).toBe(
      payload.length +
        bundle.version.length +
        statSync(join(dir, bundle.timeline_file)).size,
    );
    expect(
      await bundle.write_otioz(timeline, zip, options, status),
      status.details,
    ).toBe(true);
    expect(await bundle.write_otioz(timeline, zip, options, status)).toBe(
      false,
    );
    const oracle = process.env.OTIO_CPP_REFERENCE;
    let inputZip = zip;
    if (oracle) {
      const extracted = join(root, "cpp-extract");
      execFileSync(oracle, ["--unzip", zip, extracted]);
      expect(readFileSync(join(extracted, "media", path))).toEqual(payload);
      inputZip = join(root, "native.otioz");
      execFileSync(oracle, [timelinePath, "--zip", inputZip]);
    }
    // An untyped JavaScript caller can pass this invalid combination.
    const invalid = await Reflect.apply(bundle.read_otioz, undefined, [
      inputZip,
      { absolute_media_reference_paths: true },
      status,
    ]);
    expect(invalid).toBeNull();
    expect(status.outcome).toBe(Outcome.FILE_OPEN_FAILED);
    const extract = join(root, "ts-extract");
    const result = await bundle.read_otioz(
      inputZip,
      { extract_path: extract, absolute_media_reference_paths: true },
      status,
    );
    expect(result, status.details).toBeInstanceOf(Timeline);
    const media = (result as Timeline)
      .find_clips()[0]
      ?.media_reference() as ExternalReference;
    expect(media.target_url()).toBe(join(extract, "media", path));
    expect(readFileSync(media.target_url())).toEqual(payload);
    expect(reference.target_url()).toBe(path);
    expect(bundle.read_otiod(dir)).toBeInstanceOf(Timeline);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("conflicting media names leave no partial bundle", async () => {
  const root = mkdtempSync(join(tmpdir(), "otio-conflict-"));
  try {
    const timeline = new Timeline();
    const track = new Track();
    for (const [folder, name] of [
      ["a", "take.mov"],
      ["b", "TAKE.mov"],
    ] as const) {
      mkdirSync(join(root, folder));
      writeFileSync(join(root, folder, name), folder);
      track.append_child(
        new Clip(
          folder,
          new ExternalReference(join(folder, name)),
          new TimeRange(0, 1, 24),
        ),
      );
    }
    timeline.tracks().append_child(track);
    const options = { relative_media_base_dir: root };
    const dir = join(root, "result.otiod");
    const zip = join(root, "result.otioz");
    const dirStatus = new ErrorStatus();
    const zipStatus = new ErrorStatus();
    expect(bundle.write_otiod(timeline, dir, options, dirStatus)).toBe(false);
    expect(dirStatus.outcome).toBe(Outcome.FILE_WRITE_FAILED);
    expect(await bundle.write_otioz(timeline, zip, options, zipStatus)).toBe(
      false,
    );
    expect(zipStatus.outcome).toBe(Outcome.FILE_WRITE_FAILED);
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(zip)).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("image sequence bundles preserve frame numbers, paths, and media bytes", () => {
  const root = mkdtempSync(join(tmpdir(), "otio-sequence-"));
  try {
    mkdirSync(join(root, "plates"));
    const names = ["p.0010.exr", "p.0012.exr"];
    for (const name of names) writeFileSync(join(root, "plates", name), name);
    const range = new TimeRange(0, 4, 24);
    const sequence = new ImageSequenceReference(
      "plates",
      "p.",
      ".exr",
      10,
      2,
      24,
      4,
      MissingFramePolicy.error,
      range,
    );
    const timeline = new Timeline();
    const track = new Track();
    track.append_child(new Clip("plates", sequence, range));
    timeline.tracks().append_child(track);
    const output = join(root, "sequence.otiod");
    const status = new ErrorStatus();
    expect(
      bundle.write_otiod(
        timeline,
        output,
        { relative_media_base_dir: root },
        status,
      ),
      status.details,
    ).toBe(true);
    const copy = bundle.read_otiod(output, {}, status);
    if (!(copy instanceof Timeline)) throw new Error(status.full_description);
    const restored = copy.find_clips()[0]?.media_reference();
    if (!(restored instanceof ImageSequenceReference))
      throw new Error("expected image sequence");
    expect(restored.number_of_images_in_sequence()).toBe(names.length);
    for (const [index, name] of names.entries()) {
      const url = restored.target_url_for_image_number(index);
      expect(url).toBe("media/" + name);
      expect(readFileSync(join(output, url), "utf8")).toBe(name);
    }
    expect(sequence.target_url_base()).toBe("plates");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test.skipIf(!process.env.OTIO_TEST_ZIP64)(
  "ZIP64 media larger than four GiB",
  async () => {
    const fs = await import("node:fs");
    const root = mkdtempSync(join(tmpdir(), "otio-zip64-"));
    const size = 2 ** 32 + 17;
    try {
      const file = join(root, "large.mov");
      writeFileSync(file, "");
      const handle = fs.openSync(file, "r+");
      try {
        fs.writeSync(handle, Uint8Array.of(181), 0, 1, size - 1);
      } finally {
        fs.closeSync(handle);
      }
      const tl = new Timeline(),
        track = new Track();
      track.append_child(
        new Clip("", new ExternalReference(file), new TimeRange(0, 1, 24)),
      );
      tl.tracks().append_child(track);
      const zip = join(root, "large.otioz"),
        status = new ErrorStatus();
      expect(
        await bundle.write_otioz(tl, zip, {}, status),
        status.details,
      ).toBe(true);
      expect(statSync(zip).size).toBeGreaterThan(size);
      const extraction = join(root, "extracted");
      expect(
        await bundle.read_otioz(zip, { extract_path: extraction }, status),
        status.details,
      ).toBeInstanceOf(Timeline);
      const result = join(extraction, "media", "large.mov");
      expect(statSync(result).size).toBe(size);
      const out = fs.openSync(result, "r"),
        last = Buffer.alloc(1);
      try {
        fs.readSync(out, last, 0, 1, size - 1);
      } finally {
        fs.closeSync(out);
      }
      expect(last[0]).toBe(181);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  180_000,
);
