import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
    ImageSequenceReference,
    Outcome,
    RationalTime,
    Timeline,
    SerializableObject,
    ErrorStatus,
    serialize_json_to_string,
} from "../src/index.js";
import { parse } from "../src/json.js";

const directory = fileURLToPath(new URL("../../../tests/sample_data/", import.meta.url));
const oracle = process.env.OTIO_CPP_REFERENCE;
for (const file of readdirSync(directory).filter((f) => f.endsWith(".otio"))) {
    test(file, () => {
        const status = new ErrorStatus();
        const timeline = SerializableObject.from_json_file(directory + file, status);
        expect(status.details).toBe("");
        expect(timeline).toBeInstanceOf(Timeline);
        if (!(timeline instanceof Timeline)) throw new Error(file);
        const copy = timeline.clone(status);
        expect(copy?.to_json_string()).toBe(timeline.to_json_string());
        const pair = (t: RationalTime) => [t.value(), t.rate()];
        const duration = pair(timeline.duration(status));
        const clips = timeline.find_clips(status).map((clip) => {
            const r = timeline.range_of_child(clip, status);
            return [pair(r.start_time()), pair(r.duration())];
        });
        expect(status.details).toBe("");
        if (oracle) {
            const cpp = spawnSync(oracle, [directory + file], {
                encoding: "utf8",
                maxBuffer: 32 * 1024 * 1024,
            });
            expect(cpp.stderr).toBe("");
            expect(cpp.status).toBe(0);
            const actual = parse(serialize_json_to_string({ timeline, duration, clips }));
            expect(actual).toEqual(parse(cpp.stdout));
        }
    });
}

test("image sequence frame fields follow native integer decoding", () => {
    const sequence = new ImageSequenceReference();
    sequence.set_rate(23.976);
    sequence.dynamic_fields().extension = 1.5;
    const timeline = new Timeline();
    timeline.metadata().sequence = sequence;
    const template = timeline.to_json_string(undefined, null, 0);
    const dir = mkdtempSync(join(tmpdir(), "otio-frame-fields-"));
    const path = join(dir, "frames.otio");
    try {
        for (const key of ["start_frame", "frame_step", "frame_zero_padding"] as const) {
            for (const [token, expected] of [
                ["-2147483648", -2147483648], ["2147483647", 2147483647],
                ["2147483648", -2147483648], ["9007199254740993", 1],
                ["-9223372036854775808", 0], ["9223372036854775807", -1],
                ["18446744073709551615", -1], ["18446744073709551616", null],
                ["1.5", null], ["1.0", null], ["1e0", null],
            ] as const) {
                const input = template.replace('"' + key + '":' + sequence[key](), '"' + key + '":' + token);
                const status = new ErrorStatus();
                const decoded = Timeline.from_json_string(input, status);
                if (expected === null) {
                    expect(decoded).toBeNull();
                    expect(status.outcome).toBe(Outcome.TYPE_MISMATCH);
                } else {
                    if (!(decoded instanceof Timeline)) throw new Error(status.full_description);
                    const ref = decoded.metadata().sequence;
                    if (!(ref instanceof ImageSequenceReference)) throw new Error("missing image sequence");
                    expect(ref[key]()).toBe(expected);
                    expect(ref.rate()).toBe(23.976);
                    expect(ref.dynamic_fields().extension).toBe(1.5);
                }
                if (oracle) {
                    writeFileSync(path, input);
                    const native = spawnSync(oracle, [path], { encoding: "utf8" });
                    expect(native.status).toBe(expected === null ? 1 : 0);
                    if (expected === null) expect(native.stderr).toContain("type mismatch");
                    else expect(JSON.parse(native.stdout).timeline.metadata.sequence[key]).toBe(expected);
                }
            }
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
