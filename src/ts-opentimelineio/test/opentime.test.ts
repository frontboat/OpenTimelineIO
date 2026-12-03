import { test, expect } from "bun:test";
import {
  RationalTime as Time,
  TimeRange,
  TimeTransform,
  ErrorStatus,
} from "../src/opentime.js";
import { execFileSync } from "node:child_process";

test("rescaling, range boundaries and transform composition", () => {
  const start = new Time(48, 24),
    length = new Time(60, 30);
  expect(start.equals(length)).toBe(true);
  expect(start.strictly_equal(length)).toBe(false);
  expect(start.subtract(length).strictly_equal(new Time(0, 30))).toBe(true);
  expect(new Time(-1.5).round().value()).toBe(-2);
  const range = new TimeRange(start, length);
  expect(range.contains(range.end_time_exclusive())).toBe(false);
  expect(range.end_time_inclusive().strictly_equal(new Time(119, 30))).toBe(
    true,
  );
  expect(range.intersects(range)).toBe(true);
  expect(range.overlaps(range)).toBe(false);
  const transform = new TimeTransform(new Time(2), 0.5, 24);
  expect(transform.applied_to(range).equals(new TimeRange(72, 24, 24))).toBe(
    true,
  );
  expect(
    transform
      .applied_to(new TimeTransform(new Time(3), 2))
      .equals(new TimeTransform(new Time(5), 1, 24)),
  ).toBe(true);
});
test("ten-minute drop-frame boundaries", () => {
  const rate = 30000 / 1001;
  for (const [frame, code] of [
    [1799, "00:00:59;29"],
    [1800, "00:01:00;02"],
    [17982, "00:10:00;00"],
  ] as const) {
    expect(new Time(frame, rate).to_timecode()).toBe(code);
    expect(Time.from_timecode(code, rate).value()).toBe(frame);
  }
});
const oracle = process.env.OTIO_CPP_REFERENCE;
test.skipIf(!oracle)(
  "OpenTime matches native time strings, timecode and error outcomes",
  () => {
    const samples = execFileSync(oracle!, ["--time"], { encoding: "utf8" })
      .trimEnd()
      .split("\n");
    for (const sample of samples) {
      const [operation, rate, input, a, b, c] = sample.split("\t");
      if (
        rate === undefined ||
        input === undefined ||
        a === undefined ||
        b === undefined ||
        c === undefined
      )
        throw new Error("Incomplete native time sample: " + sample);
      const status = new ErrorStatus();
      if (operation === "format") {
        const t = new Time(+input, +rate);
        expect(
          [t.to_timecode(status), status.outcome, t.to_time_string()],
          sample,
        ).toEqual([a, +b, c]);
      } else {
        const t = Time.from_time_string(input, +rate, status);
        expect([t.value(), t.rate(), status.outcome], sample).toEqual([
          +a,
          +b,
          +c,
        ]);
      }
    }
  },
);

test("both timecode formatters update structural error statuses", () => {
  for (const format of ["to_timecode", "to_nearest_timecode"] as const) {
    const status = { outcome: ErrorStatus.Outcome.OK, details: "" };
    expect(new Time(-1, 24)[format](status)).toBe("");
    expect(status.outcome).toBe(ErrorStatus.Outcome.NEGATIVE_VALUE);
    expect(status.details).toBe(ErrorStatus.outcome_to_string(status.outcome));
    expect(new Time(24, 24)[format](24, undefined, status)).toBe("00:00:01:00");
    expect(status.outcome).toBe(ErrorStatus.Outcome.OK);
  }
});
