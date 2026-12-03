/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Adapted the C++ cases in tests/test_editAlgorithm.cpp into Bun tests for timeline-ts.
 */

// A direct object reference in TypeScript metadata reaches the cycle detector.
// A typed C++ Retainer in std::any can fail dispatch with TYPE_MISMATCH before that check.
import { test, expect } from "bun:test";
import assert from "node:assert/strict";
import {
    algo,
    Item,
    Clip,
    Gap,
    Track,
    Transition,
    MediaReference,
    ErrorStatus,
    Outcome,
    is_error,
    RationalTime,
    TimeRange,
} from "../src/index.js";
import { ReferencePoint } from "../src/editAlgorithm.js";
const time = (v: number, rate: number) => new RationalTime(v, rate);
const frames = (start: number, duration: number, rate: number) => new TimeRange(start, duration, rate);
function assertEqual(a: unknown, b: unknown) {
    if (a instanceof RationalTime && b instanceof RationalTime) expect(a.equals(b)).toBe(true);
    else if (a instanceof TimeRange && b instanceof TimeRange) expect(a.equals(b)).toBe(true);
    else expect(a).toEqual(b);
}
function assert_clip_ranges(track: Track, expected: TimeRange[]) {
    const items = track.children().filter((c) => c instanceof Item);
    expect(items.length).toBe(expected.length);
    items.forEach((item, i) => assertEqual(item.trimmed_range(), expected[i]));
}
function assert_track_ranges(track: Track, expected: TimeRange[]) {
    const items = track.children().filter((c) => c instanceof Item);
    expect(items.length).toBe(expected.length);
    items.forEach((item, i) => assertEqual(track.trimmed_range_of_child(item), expected[i]));
}
function test_edit_slice(clip_range: TimeRange, slice_time: RationalTime, slice_ranges: TimeRange[]) {
    const clip_0 = new Clip("clip_0", null, clip_range);
    const track = new Track();
    track.append_child(clip_0);

    algo.slice(track, slice_time);

    assert_track_ranges(track, slice_ranges);
}

function test_edit_slice_transitions(slice_time: RationalTime, slice_ranges: TimeRange[]) {
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 50, 24));
    const clip_2 = new Clip("clip_2", null, frames(0, 30, 24));
    const clip_3 = new Clip("clip_3", null, frames(0, 25, 24));
    const transition_0 = new Transition(
        "transition_0",
        Transition.Type.SMPTE_Dissolve,
        time(5, 24),
        time(3, 24),
    );
    const transition_1 = new Transition(
        "transition_1",
        Transition.Type.SMPTE_Dissolve,
        time(5, 24),
        time(3, 24),
    );
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.insert_child(1, transition_0);
    track.append_child(clip_2);
    track.append_child(clip_3);
    track.append_child(transition_1);

    algo.slice(track, slice_time);

    assert_track_ranges(track, slice_ranges);
}

function test_edit_slip(
    media_range: TimeRange,
    clip_range: TimeRange,
    slip_time: RationalTime,
    slip_range: TimeRange,
) {
    const media_0 = new MediaReference("media_0", media_range);
    const clip_0 = new Clip("clip_0", media_0, clip_range);

    algo.slip(clip_0, slip_time);

    const range = clip_0.trimmed_range();
    assertEqual(slip_range, range);
}

function test_edit_slide(media_range: TimeRange, slide_time: RationalTime, slide_ranges: TimeRange[]) {
    const media_0 = new MediaReference("media_0", media_range);
    const clip_0 = new Clip("clip_0", media_0, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 30, 24));
    const clip_2 = new Clip("clip_2", null, frames(0, 40, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);

    algo.slide(clip_1, slide_time);

    assert_track_ranges(track, slide_ranges);
}

function test_edit_ripple(
    delta_in: RationalTime,
    delta_out: RationalTime,
    track_ranges: TimeRange[],
    item_ranges: TimeRange[],
) {
    const clip_0 = new Gap(frames(0, 20, 24), "gap_0");
    const clip_1 = new Clip("clip_1", null, frames(5, 25, 24));
    const clip_2 = new Clip("clip_2", null, frames(5, 20, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);

    const error_status = new ErrorStatus();
    algo.ripple(clip_1, delta_in, delta_out, error_status);

    assert(!is_error(error_status));
    assert_track_ranges(track, track_ranges);
    assert_clip_ranges(track, item_ranges);
}

function test_edit_roll(
    delta_in: RationalTime,
    delta_out: RationalTime,
    track_ranges: TimeRange[],
    item_ranges: TimeRange[],
) {
    const clip_0 = new Gap(frames(0, 20, 24), "gap_0");
    const clip_1 = new Clip("clip_1", null, frames(5, 30, 24));
    const clip_2 = new Clip("clip_2", null, frames(5, 20, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);

    const error_status = new ErrorStatus();
    algo.roll(clip_1, delta_in, delta_out, error_status);

    assert(!is_error(error_status));
    assert_track_ranges(track, track_ranges);
    assert_clip_ranges(track, item_ranges);
}

function test_edit_fill(
    clip_range: TimeRange,
    track_time: RationalTime,
    reference_point: ReferencePoint,
    track_ranges: TimeRange[],
    item_ranges: TimeRange[],
) {
    // Keep the fill clip outside the track until the edit.
    const clip_0 = new Clip("clip_0", null, frames(0, 20, 24));
    const clip_1 = new Gap(frames(5, 30, 24), "gap_0");
    const clip_2 = new Clip("clip_2", null, frames(5, 20, 24));

    const clip_3 = new Clip("fill_0", null, clip_range);

    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);

    let duration = track.duration();

    const error_status = new ErrorStatus();
    algo.fill(clip_3, track, track_time, reference_point, error_status);

    let new_duration = track.duration();

    if (reference_point == ReferencePoint.Sequence) {
        assertEqual(new_duration, duration);
    }
    assert(!is_error(error_status));
    assert_track_ranges(track, track_ranges);
    assert_clip_ranges(track, item_ranges);
}

test("test_edit_slice_1", () => {
    // Slice in the middle.
    test_edit_slice(frames(0, 24, 24), time(12, 24), [frames(0, 12, 24), frames(12, 12, 24)]);

    // Slice at the beginning.
    test_edit_slice(frames(0, 24, 24), time(0, 24), [frames(0, 24, 24)]);

    // Slice near the beginning.
    test_edit_slice(frames(0, 24, 24), time(1, 24), [frames(0, 1, 24), frames(1, 23, 24)]);

    // Slice near the end.
    test_edit_slice(frames(0, 24, 24), time(23, 24), [frames(0, 23, 24), frames(23, 1, 24)]);

    // Slice at the end.
    test_edit_slice(frames(0, 24, 24), time(24, 24), [frames(0, 24, 24)]);
});

test("test_edit_slice_2", () => {
    // Use three clips with different frame rates. Repeat the slice after removing one item.
    const clip_0 = new Clip("clip_0", null, frames(0, 71.94, 23.98));
    const clip_1 = new Clip("clip_1", null, frames(0, 71.94, 23.98));
    const clip_2 = new Clip("clip_2", null, frames(90, 90, 30));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);

    const error_status = new ErrorStatus();
    algo.slice(track, time(121, 30), true, error_status);

    assert(!is_error(error_status));
    assert_clip_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(0, 31, 30),
        frames(31, 59, 30),
        frames(90, 90, 30),
    ]);
    assert_track_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(90, 31, 30),
        frames(121, 59, 30),
        frames(180, 90, 30),
    ]);

    algo.slice(track, time(122, 30), true, error_status);

    assert(!is_error(error_status));
    assert_clip_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(0, 31, 30),
        frames(31, 1, 30),
        frames(32, 58, 30),
        frames(90, 90, 30),
    ]);
    assert_track_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(90, 31, 30),
        frames(121, 1, 30),
        frames(122, 58, 30),
        frames(180, 90, 30),
    ]);

    track.remove_child(2); // Remove the one-frame item.

    assert_clip_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(0, 31, 30),
        frames(32, 58, 30),
        frames(90, 90, 30),
    ]);

    assert_track_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(90, 31, 30),
        frames(121, 58, 30),
        frames(179, 90, 30),
    ]);

    // A second slice at the start of a clip leaves the track unchanged.
    algo.slice(track, time(121, 30), true, error_status);

    assert(!is_error(error_status));
    assert_clip_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(0, 31, 30),
        frames(32, 58, 30),
        frames(90, 90, 30),
    ]);

    assert_track_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(90, 31, 30),
        frames(121, 58, 30),
        frames(179, 90, 30),
    ]);

    // Slice one frame later.
    algo.slice(track, time(122, 30), true, error_status);

    assert(!is_error(error_status));
    assert_clip_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(0, 31, 30),
        frames(32, 1, 30),
        frames(33, 57, 30),
        frames(90, 90, 30),
    ]);
    assert_track_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(90, 31, 30),
        frames(121, 1, 30),
        frames(122, 57, 30),
        frames(179, 90, 30),
    ]);

    // Slicing at the last clip's start preserves all ranges.
    algo.slice(track, time(179, 30), true, error_status);

    assert(!is_error(error_status));
    assert_clip_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(0, 31, 30),
        frames(32, 1, 30),
        frames(33, 57, 30),
        frames(90, 90, 30),
    ]);
    assert_track_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(90, 31, 30),
        frames(121, 1, 30),
        frames(122, 57, 30),
        frames(179, 90, 30),
    ]);
});

test("test_edit_slice_transitions_1", () => {
    // Four clips with two transitions.
    test_edit_slice_transitions(time(24, 24), [
        frames(0, 24, 24),
        frames(24, 50, 24),
        frames(74, 30, 24),
        frames(104, 25, 24),
    ]);

    test_edit_slice_transitions(time(23, 24), [
        frames(0, 23, 24),
        frames(23, 1, 24),
        frames(24, 50, 24),
        frames(74, 30, 24),
        frames(104, 25, 24),
    ]);
});

test("test_edit_overwrite_0", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);

    // Overwrite past the clip.
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const error_status = new ErrorStatus();
    algo.overwrite(clip_1, track, frames(48, 24, 24), true, null, error_status);

    assert(!is_error(error_status));
    assertEqual(track.children().length, 3);
    assert(track.children()[1] instanceof Gap);
    const duration = track.duration();
    assertEqual(duration, time(72, 24));
    let range = clip_1.trimmed_range_in_parent()!;
    assertEqual(range, frames(48, 24, 24));
});

test("test_edit_overwrite_1", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);

    // Overwrite past the clip.
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const error_status = new ErrorStatus();
    algo.overwrite(clip_1, track, frames(48, 24, 24), true, null, error_status);

    assert(!is_error(error_status));
    assertEqual(track.children().length, 3);
    assert(track.children()[1] instanceof Gap);
    const duration = track.duration();
    assertEqual(duration, time(72, 24));
    let range = clip_1.trimmed_range_in_parent()!;
    assertEqual(range, frames(48, 24, 24));
});

test("test_edit_overwrite_2", () => {
    const clip_0 = new Clip("clip_0", null, frames(1, 100, 24));
    const track = new Track();
    track.append_child(clip_0);

    // Overwrite a single frame inside the clip.
    const clip_1 = new Clip("clip_1", null, frames(1, 1, 24));
    const error_status = new ErrorStatus();
    algo.overwrite(clip_1, track, frames(42, 1, 24), true, null, error_status);

    assert(!is_error(error_status));
    const duration = track.duration();
    assertEqual(duration, time(100, 24));
    assert_clip_ranges(track, [frames(1, 42, 24), frames(1, 1, 24), frames(44, 57, 24)]);
    assert_track_ranges(track, [frames(0, 42, 24), frames(42, 1, 24), frames(43, 57, 24)]);
});

test("test_edit_overwrite_3", () => {
    // Create a track with two clips and overwrite a portion of both.
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);

    // Overwrite both clips.
    const clip_2 = new Clip("clip_2", null, frames(0, 24, 24));
    const duration = track.duration();
    const error_status = new ErrorStatus();
    algo.overwrite(clip_2, track, frames(12, 24, 24), true, null, error_status);

    assert(!is_error(error_status));
    const new_duration = track.duration();
    assertEqual(new_duration, duration);
    assert_track_ranges(track, [frames(0, 12, 24), frames(12, 24, 24), frames(36, 12, 24)]);
});

test("test_edit_overwrite_partial_first_full_last", () => {
    // The overwrite covers half of clip_1 and all of clip_2. It ends at the composition boundary.
    // The C++ regression passed a pointer to remove_child(int). Its conversion to index 1 removed the wrong clip.
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const clip_2 = new Clip("clip_2", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);

    const over = new Clip("over", null, frames(0, 100, 24));
    const error_status = new ErrorStatus();
    algo.overwrite(over, track, frames(36, 36, 24), true, null, error_status);

    // Expect clip_0, the first half of clip_1, and the replacement clip, in that order.
    assert(!is_error(error_status));
    assert(track.children().length == 3);
    assert((track.children()[1] as Clip).name() == "clip_1");
    assert((track.children()[2] as Clip).name() == "over");
    assert_track_ranges(track, [frames(0, 24, 24), frames(24, 12, 24), frames(36, 36, 24)]);
});

test("test_edit_overwrite_4", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 704, 24));
    const track = new Track();
    track.append_child(clip_0);

    // Overwrite one portion of the clip.
    const over_1 = new Clip("over_1", null, frames(0, 1, 24));
    const duration = track.duration();
    const error_status = new ErrorStatus();
    algo.overwrite(over_1, track, frames(272, 1, 24), true, null, error_status);

    assert(!is_error(error_status));
    const new_duration = track.duration();
    assertEqual(new_duration, duration);
    assert_track_ranges(track, [frames(0, 272, 24), frames(272, 1, 24), frames(273, 431, 24)]);
    assert_clip_ranges(track, [frames(0, 272, 24), frames(0, 1, 24), frames(273, 431, 24)]);
});

test("test_edit_overwrite_5", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 704, 30));
    const track = new Track();
    track.append_child(clip_0);

    // Overwrite one portion of the clip.
    const over_1 = new Clip("over_1", null, frames(0, 1, 30));
    const duration = track.duration();
    const error_status = new ErrorStatus();
    algo.overwrite(over_1, track, frames(272, 1, 30), true, null, error_status);
    assert(!is_error(error_status));
    {
        const new_duration = track.duration();
        assertEqual(new_duration, duration);
    }
    assert_track_ranges(track, [frames(0, 272, 30), frames(272, 1, 30), frames(273, 431, 30)]);
    assert_clip_ranges(track, [frames(0, 272, 30), frames(0, 1, 30), frames(273, 431, 30)]);

    // Overwrite another portion of the clip.
    const over_2 = new Clip("over_2", null, frames(0, 1, 30));

    algo.overwrite(over_2, track, frames(360, 1, 30), true, null, error_status);

    assert(!is_error(error_status));
    {
        const new_duration = track.duration();
        assertEqual(new_duration, duration);
    }
    assert_track_ranges(track, [
        frames(0, 272, 30),
        frames(272, 1, 30),
        frames(273, 87, 30),
        frames(360, 1, 30),
        frames(361, 343, 30),
    ]);
    assert_clip_ranges(track, [
        frames(0, 272, 30),
        frames(0, 1, 30),
        frames(273, 87, 30),
        frames(0, 1, 30),
        frames(361, 343, 30),
    ]);

    // Overwrite the same portion of the clip.
    const over_3 = new Clip("over_3", null, frames(0, 1, 30));

    algo.overwrite(over_3, track, frames(360, 1, 30), true, null, error_status);

    assert(!is_error(error_status));
    {
        const new_duration = track.duration();
        assertEqual(new_duration, duration);
    }
    assert_track_ranges(track, [
        frames(0, 272, 30),
        frames(272, 1, 30),
        frames(273, 87, 30),
        frames(360, 1, 30),
        frames(361, 343, 30),
    ]);
    assert_clip_ranges(track, [
        frames(0, 272, 30),
        frames(0, 1, 30),
        frames(273, 87, 30),
        frames(0, 1, 30),
        frames(361, 343, 30),
    ]);
});

test("test_edit_overwrite_6", () => {
    // Create a track with three clips of different rates.
    const clip_0 = new Clip("clip_0", null, frames(0, 71.94, 23.98));
    const clip_1 = new Clip("clip_1", null, frames(0, 71.94, 23.98));
    const clip_2 = new Clip("clip_2", null, frames(90, 90, 30));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);

    // Overwrite one portion of the clip.
    const over_1 = new Clip("over_1", null, frames(0, 1, 30));

    const duration = track.duration();
    const error_status = new ErrorStatus();
    algo.overwrite(over_1, track, frames(137, 1, 30), true, null, error_status);

    assert(!is_error(error_status));
    const new_duration = track.duration();
    assertEqual(new_duration, duration);
    assert_track_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(90, 47, 30),
        frames(137, 1, 30),
        frames(138, 42, 30),
        frames(180, 90, 30),
    ]);
    assert_clip_ranges(track, [
        frames(0, 71.94, 23.98),
        frames(0, 47, 30),
        frames(0, 1, 30),
        frames(48, 42, 30),
        frames(90, 90, 30),
    ]);
});

test("test_edit_overwrite_7", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 704, 24));
    const track = new Track();
    track.append_child(clip_0);

    // Overwrite past the clip, creating a gap.
    const over_1 = new Clip("over_1", null, frames(0, 1, 24));
    const duration = track.duration();
    const error_status = new ErrorStatus();
    algo.overwrite(over_1, track, frames(800, 1, 24), true, null, error_status);

    assert(!is_error(error_status));
    const new_duration = track.duration();
    assertEqual(new_duration, time(801, 24));
    assert_track_ranges(track, [frames(0, 704, 24), frames(704, 96, 24), frames(800, 1, 24)]);
    assert_clip_ranges(track, [frames(0, 704, 24), frames(0, 96, 24), frames(0, 1, 24)]);
});

test("test_edit_overwrite_8", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 704, 24));
    const track = new Track();
    track.append_child(clip_0);

    // Overwrite before the clip, creating a gap.
    const over_1 = new Clip("over_1", null, frames(0, 1, 24));
    const duration = track.duration();
    const error_status = new ErrorStatus();
    algo.overwrite(over_1, track, frames(-30, 1, 24), true, null, error_status);

    assert(!is_error(error_status));
    const new_duration = track.duration();
    assertEqual(new_duration, time(734, 24));
    assert_track_ranges(track, [frames(0, 1, 24), frames(1, 29, 24), frames(30, 704, 24)]);
    assert_clip_ranges(track, [frames(0, 1, 24), frames(0, 29, 24), frames(0, 704, 24)]);
});

test("test_edit_overwrite_9", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 704, 24));
    const track = new Track();
    track.append_child(clip_0);

    // The overwrite starts before the clip and overlaps it. The track keeps its duration.
    const over_1 = new Clip("over_1", null, frames(0, 100, 24));
    const duration = track.duration();
    const error_status = new ErrorStatus();
    algo.overwrite(over_1, track, frames(-30, 70, 24), true, null, error_status);

    assert(!is_error(error_status));
    const new_duration = track.duration();
    assertEqual(new_duration, duration);
    assert_track_ranges(track, [frames(0, 70, 24), frames(70, 634, 24)]);
    assert_clip_ranges(track, [frames(0, 70, 24), frames(70, 634, 24)]);
});

test("test_edit_overwrite_10", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 704, 24));
    const track = new Track();
    track.append_child(clip_0);

    const over_1 = new Clip("over_1", null, frames(0, 100, 24));
    const duration = track.duration();
    const error_status = new ErrorStatus();
    algo.overwrite(over_1, track, frames(20, 70, 24), true, null, error_status);

    assert(!is_error(error_status));
    const new_duration = track.duration();
    assert_track_ranges(track, [frames(0, 20, 24), frames(20, 70, 24), frames(90, 614, 24)]);
    assert_clip_ranges(track, [frames(0, 20, 24), frames(0, 70, 24), frames(90, 614, 24)]);
});

// Insert halfway through clip_0.
test("test_edit_insert_1", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);

    const insert_1 = new Clip("insert_1", null, frames(0, 12, 24));
    const error_status = new ErrorStatus();
    algo.insert(insert_1, track, time(12, 24), true, null, error_status);

    assert(!is_error(error_status));
    assertEqual(track.children().length, 4);
    const duration = track.duration();
    assertEqual(duration, time(60, 24));
    assert_track_ranges(track, [
        frames(0, 12, 24),
        frames(12, 12, 24),
        frames(24, 12, 24),
        frames(36, 24, 24),
    ]);
});

// Insert at the start of clip_0.
test("test_edit_insert_2", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);

    const insert_1 = new Clip("insert_1", null, frames(0, 12, 24));
    const error_status = new ErrorStatus();
    algo.insert(insert_1, track, time(0, 24), true, null, error_status);

    assert(!is_error(error_status));
    assertEqual(track.children().length, 3);

    const duration = track.duration();
    assertEqual(duration, time(60, 24));
    assert_track_ranges(track, [frames(0, 12, 24), frames(12, 24, 24), frames(36, 24, 24)]);
});

// An insertion at frame -1 places the new clip first.
test("test_edit_insert_3", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);

    const insert_1 = new Clip("insert_1", null, frames(0, 12, 24));
    const error_status = new ErrorStatus();
    algo.insert(insert_1, track, time(-1, 24), true, null, error_status);

    assert(!is_error(error_status));
    assertEqual(track.children().length, 3);

    const duration = track.duration();
    assertEqual(duration, time(60, 24));
    let range = clip_0.trimmed_range_in_parent()!;
    assertEqual(range, frames(12, 24, 24));
    range = clip_1.trimmed_range_in_parent()!;
    assertEqual(range, frames(36, 24, 24));
    range = insert_1.trimmed_range_in_parent()!;
    assertEqual(range, frames(0, 12, 24));
});

// Insert at the start of clip_1.
test("test_edit_insert_4", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);

    const insert_1 = new Clip("insert_1", null, frames(0, 12, 24));
    const error_status = new ErrorStatus();
    algo.insert(insert_1, track, time(24, 24), true, null, error_status);

    assert(!is_error(error_status));
    const duration = track.duration();
    assertEqual(duration, time(60, 24));
    assert_track_ranges(track, [frames(0, 24, 24), frames(24, 12, 24), frames(36, 24, 24)]);
});

// Append after the last clip.
test("test_edit_insert_4", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);

    const insert_1 = new Clip("insert_1", null, frames(0, 12, 24));
    const error_status = new ErrorStatus();
    algo.insert(insert_1, track, time(48, 24), true, null, error_status);

    assert(!is_error(error_status));
    const duration = track.duration();
    assertEqual(duration, time(60, 24));
    assert_track_ranges(track, [frames(0, 24, 24), frames(24, 24, 24), frames(48, 12, 24)]);
});

// Insert near the beginning of clip_0.
test("test_edit_insert_5", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);

    const insert_1 = new Clip("insert_1", null, frames(0, 12, 24));
    const error_status = new ErrorStatus();
    algo.insert(insert_1, track, time(1, 24), true, null, error_status);

    assert(!is_error(error_status));
    const duration = track.duration();
    assertEqual(duration, time(60, 24));
    assert_track_ranges(track, [frames(0, 1, 24), frames(1, 12, 24), frames(13, 23, 24), frames(36, 24, 24)]);
});

// Insert near the end of clip_1.
test("test_edit_insert_6", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 24, 24));
    const clip_1 = new Clip("clip_1", null, frames(0, 24, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);

    const insert_1 = new Clip("insert_1", null, frames(0, 12, 24));
    const error_status = new ErrorStatus();
    algo.insert(insert_1, track, time(47, 24), true, null, error_status);

    assert(!is_error(error_status));
    const duration = track.duration();
    assertEqual(duration, time(60, 24));
    assert_track_ranges(track, [
        frames(0, 24, 24),
        frames(24, 23, 24),
        frames(47, 12, 24),
        frames(59, 1, 24),
    ]);
});

// Move the middle clip to the end, then restore its original position.
test("test_edit_insert_7", () => {
    const error_status = new ErrorStatus();

    const clip_0 = new Clip("PSR63_2012-06-02", null, frames(0, 71.94, 23.98));
    const clip_1 = new Clip("Dinky_2015-06-11", null, frames(0, 71.94, 23.98));
    const clip_2 = new Clip("BART_2021-02-07", null, frames(90, 90, 30));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);
    const duration = track.duration();

    track.remove_child(1);

    const new_duration = track.duration();
    assertEqual(new_duration, time(180, 30));

    assert_clip_ranges(track, [frames(0, 71.94, 23.98), frames(90, 90, 30)]);

    algo.insert(clip_1, track, time(180, 30), true, null, error_status);

    assert(!is_error(error_status));
    {
        const new_duration = track.duration();
        assertEqual(new_duration, duration);
    }
    assert_clip_ranges(track, [frames(0, 71.94, 23.98), frames(90, 90, 30), frames(0, 71.94, 23.98)]);

    track.remove_child(2);

    {
        const new_duration = track.duration();
        assertEqual(new_duration, time(180, 30));
    }

    assert_clip_ranges(track, [frames(0, 71.94, 23.98), frames(90, 90, 30)]);

    // Restore clip_1 between clip_0 and clip_2.
    algo.insert(clip_1, track, time(90, 30), true, null, error_status);

    {
        const new_duration = track.duration();
        assertEqual(new_duration, duration);
    }
    assert_clip_ranges(track, [frames(0, 71.94, 23.98), frames(0, 71.94, 23.98), frames(90, 90, 30)]);
});

// Insert within clip_0.
test("test_edit_insert_8", () => {
    const error_status = new ErrorStatus();

    const clip_0 = new Clip("spiderman", null, frames(1575360, 3809, 23.976024));
    const clip_1 = new Clip("spider insert", null, frames(1575360, 1, 23.976024));
    const track = new Track();
    track.append_child(clip_0);

    algo.insert(clip_1, track, time(141, 23.976024), true, null, error_status);

    assert(!is_error(error_status));
    assert_clip_ranges(track, [
        frames(1575360, 141, 23.976024),
        frames(1575360, 1, 23.976024),
        frames(1575501, 3668, 23.976024),
    ]);

    assert_track_ranges(track, [
        frames(0, 141, 23.976024),
        frames(141, 1, 23.976024),
        frames(142, 3668, 23.976024),
    ]);
});

test("test_edit_slip", () => {
    const media_range = frames(-15, 63, 24);
    const clip_range = frames(0, 36, 24);

    // Slip +5 frames.
    test_edit_slip(media_range, clip_range, time(5, 24), frames(5, 36, 24));

    // Slip +12 frames.
    test_edit_slip(media_range, clip_range, time(12, 24), frames(12, 36, 24));

    // Slip +20 frames.
    test_edit_slip(media_range, clip_range, time(20, 24), frames(12, 36, 24));

    // Slip -5 frames
    test_edit_slip(media_range, clip_range, time(-5, 24), frames(-5, 36, 24));

    // Slip -15 frames
    test_edit_slip(media_range, clip_range, time(-15, 24), frames(-15, 36, 24));

    // Slip -30 frames
    test_edit_slip(media_range, clip_range, time(-30, 24), frames(-15, 36, 24));
});

test("test_edit_slide", () => {
    const media_range = frames(0, 48, 24);

    // A zero-frame slide preserves the ranges.
    test_edit_slide(media_range, time(0, 24), [frames(0, 24, 24), frames(24, 30, 24), frames(54, 40, 24)]);

    // Slide right +12.
    test_edit_slide(media_range, time(12, 24), [frames(0, 36, 24), frames(36, 30, 24), frames(66, 40, 24)]);

    // The available media limits the slide to the right.
    test_edit_slide(media_range, time(48, 24), [frames(0, 48, 24), frames(48, 30, 24), frames(78, 40, 24)]);

    // Slide left -10.
    test_edit_slide(media_range, time(-10, 24), [frames(0, 14, 24), frames(14, 30, 24), frames(44, 40, 24)]);

    // A slide of -24 frames exceeds the limit. The ranges stay the same.
    test_edit_slide(media_range, time(-24, 24), [frames(0, 24, 24), frames(24, 30, 24), frames(54, 40, 24)]);
});

test("test_edit_trim_1", () => {
    const clip_0 = new Gap(frames(0, 20, 24), "gap_0");
    const clip_1 = new Clip("clip_1", null, frames(5, 50, 24));
    const clip_2 = new Clip("clip_1", null, frames(0, 10, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);
    const duration = track.duration();

    const error_status = new ErrorStatus();
    algo.trim(clip_1, time(5, 24), time(0, 24), null, error_status);

    assert(!is_error(error_status));
    const new_duration = track.duration();
    assertEqual(new_duration, duration);
    assert_track_ranges(track, [frames(0, 25, 24), frames(25, 45, 24), frames(70, 10, 24)]);
});

// The next clip prevents an extension.
test("test_edit_trim_2", () => {
    const clip_0 = new Gap(frames(0, 20, 24), "gap_0");
    const clip_1 = new Clip("clip_1", null, frames(5, 50, 24));
    const clip_2 = new Clip("clip_1", null, frames(0, 10, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);

    const duration = track.duration();

    const error_status = new ErrorStatus();
    algo.trim(clip_1, time(0, 24), time(5, 24), null, error_status);

    assert(!is_error(error_status));
    const new_duration = track.duration();
    assertEqual(new_duration, duration);
    assert_track_ranges(track, [frames(0, 20, 24), frames(20, 50, 24), frames(70, 10, 24)]);
    assert_clip_ranges(track, [frames(0, 20, 24), frames(5, 50, 24), frames(0, 10, 24)]);
});

// Shortening the clip leaves a gap.
test("test_edit_trim_3", () => {
    const clip_0 = new Gap(frames(0, 20, 24), "gap_0");
    const clip_1 = new Clip("clip_1", null, frames(5, 50, 24));
    const clip_2 = new Clip("clip_1", null, frames(0, 10, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);

    const duration = track.duration();

    const error_status = new ErrorStatus();
    algo.trim(clip_1, time(0, 24), time(-5, 24), null, error_status);

    assert(!is_error(error_status));
    const new_duration = track.duration();
    assertEqual(new_duration, duration);
    assert_track_ranges(track, [
        frames(0, 20, 24),
        frames(20, 45, 24),
        frames(65, 5, 24),
        frames(70, 10, 24),
    ]);
    assert_clip_ranges(track, [frames(0, 20, 24), frames(5, 45, 24), frames(0, 5, 24), frames(0, 10, 24)]);
});

test("test_edit_ripple_1", () => {
    test_edit_ripple(
        time(10, 24),
        time(0, 24),
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 15, 24), frames(35, 20, 24)],
        [frames(0, 20, 24), frames(15, 15, 24), frames(5, 20, 24)],
    );
});

test("test_edit_ripple_2", () => {
    test_edit_ripple(
        time(-10, 24),
        time(0, 24),
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 30, 24), frames(50, 20, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(0, 30, 24), frames(5, 20, 24)],
    );
});

test("test_edit_ripple_3", () => {
    test_edit_ripple(
        time(0, 24),
        time(10, 24),
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 35, 24), frames(55, 20, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(5, 35, 24), frames(5, 20, 24)],
    );
});

test("test_edit_ripple_4", () => {
    test_edit_ripple(
        time(0, 24),
        time(-10, 24),
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 15, 24), frames(35, 20, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(5, 15, 24), frames(5, 20, 24)],
    );
});

test("test_edit_roll_1", () => {
    test_edit_roll(
        time(10, 24),
        time(0, 24),
        // Expected ranges on the track
        [frames(0, 30, 24), frames(30, 20, 24), frames(50, 20, 24)],
        // Expected source ranges
        [frames(0, 30, 24), frames(15, 20, 24), frames(5, 20, 24)],
    );
});

test("test_edit_roll_2", () => {
    test_edit_roll(
        time(-10, 24),
        time(0, 24),
        // Expected ranges on the track
        [frames(0, 15, 24), frames(15, 35, 24), frames(50, 20, 24)],
        // Expected source ranges
        [frames(0, 15, 24), frames(0, 35, 24), frames(5, 20, 24)],
    );
});

test("test_edit_roll_3", () => {
    test_edit_roll(
        time(0, 24),
        time(10, 24),
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 40, 24), frames(60, 10, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(5, 40, 24), frames(15, 10, 24)],
    );
});

test("test_edit_roll_4", () => {
    test_edit_roll(
        time(0, 24),
        time(-10, 24),
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 25, 24), frames(45, 25, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(5, 25, 24), frames(0, 25, 24)],
    );
});

// Fit adds a LinearTimeWarp effect when the clip is longer than the gap.
test("test_edit_fill_1", () => {
    test_edit_fill(
        frames(0, 35, 24),
        time(20, 24),
        ReferencePoint.Fit,
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 35, 24), frames(55, 20, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(0, 35, 24), frames(5, 20, 24)],
    );
});

// With Source, a clip longer than the gap overwrites the start of the next clip.
test("test_edit_fill_2", () => {
    test_edit_fill(
        frames(0, 35, 24),
        time(20, 24),
        ReferencePoint.Source,
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 35, 24), frames(55, 15, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(0, 35, 24), frames(10, 15, 24)],
    );
});

// With Source, this clip fills the gap exactly.
test("test_edit_fill_3", () => {
    test_edit_fill(
        frames(0, 30, 24),
        time(20, 24),
        ReferencePoint.Source,
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 30, 24), frames(50, 20, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(0, 30, 24), frames(5, 20, 24)],
    );
});

// With Source, a shorter clip leaves part of the gap.
test("test_edit_fill_4", () => {
    test_edit_fill(
        frames(0, 5, 24),
        time(20, 24),
        ReferencePoint.Source,
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 5, 24), frames(25, 25, 24), frames(50, 20, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(0, 5, 24), frames(10, 25, 24), frames(5, 20, 24)],
    );
});

// With Sequence, the trimmed clip fills the gap exactly.
test("test_edit_fill_5", () => {
    test_edit_fill(
        frames(0, 35, 24),
        time(20, 24),
        ReferencePoint.Sequence,
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 30, 24), frames(50, 20, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(5, 30, 24), frames(5, 20, 24)],
    );
});

// With Sequence, the overlap between the source ranges supplies 15 frames.
test("test_edit_fill_6", () => {
    test_edit_fill(
        frames(-10, 30, 24),
        time(20, 24),
        ReferencePoint.Sequence,
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 15, 24), frames(35, 15, 24), frames(50, 20, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(5, 15, 24), frames(20, 15, 24), frames(5, 20, 24)],
    );
});

// With Sequence, the five-frame clip leaves part of the gap.
test("test_edit_fill_7", () => {
    test_edit_fill(
        frames(10, 5, 24),
        time(20, 24),
        ReferencePoint.Sequence,
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 5, 24), frames(25, 25, 24), frames(50, 20, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(10, 5, 24), frames(10, 25, 24), frames(5, 20, 24)],
    );
});

// With Sequence, the five-frame clip leaves part of the gap.
test("test_edit_fill_8", () => {
    test_edit_fill(
        frames(10, 5, 24),
        time(20, 24),
        ReferencePoint.Sequence,
        // Expected ranges on the track
        [frames(0, 20, 24), frames(20, 5, 24), frames(25, 25, 24), frames(50, 20, 24)],
        // Expected source ranges
        [frames(0, 20, 24), frames(10, 5, 24), frames(10, 25, 24), frames(5, 20, 24)],
    );
});

// Remove the middle clip.
test("test_edit_remove_0", () => {
    const clip_0 = new Clip("clip_0", null, frames(0, 50, 24));
    const clip_1 = new Clip("clip_1", null, frames(5, 50, 24));
    const clip_2 = new Clip("clip_2", null, frames(0, 10, 24));

    const fill_0 = new Clip("fill_0", null, frames(0, 10, 24));
    const track = new Track();
    track.append_child(clip_0);
    track.append_child(clip_1);
    track.append_child(clip_2);

    const duration = track.duration();

    const error_status = new ErrorStatus();

    // Replace the second clip with a gap.
    algo.remove(track, time(55, 24), true, null, error_status);

    assert(!is_error(error_status));
    {
        const new_duration = track.duration();
        assertEqual(new_duration, duration);
    }
    assert_track_ranges(track, [frames(0, 50, 24), frames(50, 50, 24), frames(100, 10, 24)]);
    assert_clip_ranges(track, [frames(0, 50, 24), frames(5, 50, 24), frames(0, 10, 24)]);

    // Replace that gap with fill_0.
    algo.remove(track, time(55, 24), true, fill_0, error_status);

    assert(!is_error(error_status));
    {
        const new_duration = track.duration();
        assertEqual(new_duration, time(70, 24));
    }
    assert_track_ranges(track, [frames(0, 50, 24), frames(50, 10, 24), frames(60, 10, 24)]);
    assert_clip_ranges(track, [frames(0, 50, 24), frames(0, 10, 24), frames(0, 10, 24)]);
});

test("regression: slice fails gracefully", () => {
    const big_clip = new Clip("big clip", null, frames(0, 24, 24));
    big_clip.metadata()["cycle"] = big_clip;

    const track = new Track();
    track.append_child(big_clip);

    const error_status = new ErrorStatus();

    algo.slice(track, time(12, 24), false, error_status);

    assert(is_error(error_status));
    assert(error_status.outcome == Outcome.OBJECT_CYCLE);

    delete big_clip.metadata().cycle;
});

test("regression: overwrite fails gracefully", () => {
    const big_clip = new Clip("big clip", null, frames(0, 24, 24));
    big_clip.metadata()["cycle"] = big_clip;

    const small_clip = new Clip("small clip", null, frames(0, 5, 24));
    small_clip.metadata()["cycle"] = small_clip;

    const track = new Track();
    track.append_child(big_clip);

    const error_status = new ErrorStatus();

    algo.overwrite(small_clip, track, frames(0, 12, 24), true, null, error_status);

    assert(is_error(error_status));
    assert(error_status.outcome == Outcome.OBJECT_CYCLE);

    delete big_clip.metadata().cycle;
    delete small_clip.metadata().cycle;
});

test("regression: insert fails gracefully", () => {
    const big_clip = new Clip("big clip", null, frames(0, 24, 24));
    big_clip.metadata()["cycle"] = big_clip;

    const small_clip = new Clip("small clip", null, frames(0, 5, 24));
    small_clip.metadata()["cycle"] = small_clip;

    const track = new Track();
    track.append_child(big_clip);

    const error_status = new ErrorStatus();

    algo.insert(small_clip, track, time(12, 24), true, null, error_status);

    assert(is_error(error_status));
    assert(error_status.outcome == Outcome.OBJECT_CYCLE);

    delete big_clip.metadata().cycle;
    delete small_clip.metadata().cycle;
});

test("regression: fill fails gracefully", () => {
    const big_clip = new Clip("big clip", null, frames(0, 24, 24));
    big_clip.metadata()["cycle"] = big_clip;

    const small_clip = new Clip("small clip", null, frames(0, 5, 24));
    small_clip.metadata()["cycle"] = small_clip;

    const small_clip2 = new Clip("small clip 2", null, frames(0, 5, 24));
    small_clip2.metadata()["cycle"] = small_clip2;

    const gap = new Gap(frames(0, 20, 24), "gap");

    const track = new Track();
    track.append_child(small_clip);
    track.append_child(gap);
    track.append_child(small_clip2);

    const error_status = new ErrorStatus();

    algo.fill(big_clip, track, time(12, 24), ReferencePoint.Sequence, error_status);

    assert(is_error(error_status));
    assert(error_status.outcome == Outcome.OBJECT_CYCLE);

    delete big_clip.metadata().cycle;
    delete small_clip.metadata().cycle;
    delete small_clip2.metadata().cycle;
});

// Nonzero source offsets expose edits that confuse source time with track time.
test("test_edit_source_ranges", () => {
    const tr = (start: number, duration: number) => {
        return frames(start, duration, 24);
    };
    const rt = (value: number) => {
        return time(value, 24);
    };

    // A track with clips A and B, optionally with a gap between them.
    const make_track = (gap: boolean) => {
        const track = new Track();
        track.append_child(new Clip("A", null, tr(100, 10)));
        if (gap) track.append_child(new Gap(tr(0, 10)));
        track.append_child(new Clip("B", null, tr(200, 10)));
        return track;
    };
    const child = (track: Track, index: number) => {
        return track.children()[index] as Item;
    };
    const error_status = new ErrorStatus();

    // Overwrite the end of A and the start of B.
    let track = make_track(false);
    algo.overwrite(new Clip("C", null, tr(300, 4)), track, tr(8, 4), true, null, error_status);
    assert(!is_error(error_status));
    assert_clip_ranges(track, [tr(100, 8), tr(300, 4), tr(202, 8)]);

    // Overwrite inside A with a longer clip.
    track = make_track(false);
    algo.overwrite(new Clip("C", null, tr(300, 10)), track, tr(3, 4), true, null, error_status);
    assert(!is_error(error_status));
    assert_clip_ranges(track, [tr(100, 3), tr(300, 4), tr(107, 3), tr(200, 10)]);

    // Insert into A.
    track = make_track(false);
    algo.insert(new Clip("C", null, tr(300, 4)), track, rt(3), true, null, error_status);
    assert(!is_error(error_status));
    assert_clip_ranges(track, [tr(100, 3), tr(300, 4), tr(103, 7), tr(200, 10)]);

    // Roll the start of B left. A must retain at least one frame.
    for (const delta of [-10, -15]) {
        track = make_track(false);
        algo.roll(child(track, 1), rt(delta), rt(0), error_status);
        assert(!is_error(error_status));
        assert_clip_ranges(track, [tr(100, 1), tr(191, 19)]);
    }

    // Ripple the start of A both ways.
    track = make_track(false);
    algo.ripple(child(track, 0), rt(3), rt(0), error_status);
    assert(!is_error(error_status));
    assert_clip_ranges(track, [tr(103, 7), tr(200, 10)]);
    algo.ripple(child(track, 0), rt(-6), rt(0), error_status);
    assert(!is_error(error_status));
    assert_clip_ranges(track, [tr(97, 13), tr(200, 10)]);

    // Trimming the start of B creates a gap. Extending B back into A preserves A.
    track = make_track(false);
    algo.trim(child(track, 1), rt(3), rt(0), null, error_status);
    assert(!is_error(error_status));
    assert_clip_ranges(track, [tr(100, 10), tr(0, 3), tr(203, 7)]);
    track = make_track(false);
    algo.trim(child(track, 1), rt(-3), rt(0), null, error_status);
    assert(!is_error(error_status));
    assert_clip_ranges(track, [tr(100, 10), tr(200, 10)]);

    // Trim the end of A into the gap and away from it.
    track = make_track(true);
    algo.trim(child(track, 0), rt(0), rt(3), null, error_status);
    assert(!is_error(error_status));
    assert_clip_ranges(track, [tr(100, 13), tr(0, 7), tr(200, 10)]);
    algo.trim(child(track, 0), rt(0), rt(-6), null, error_status);
    assert(!is_error(error_status));
    assert_clip_ranges(track, [tr(100, 7), tr(0, 13), tr(200, 10)]);
});

test("a rejected replacement preserves child identity, order, and ownership", () => {
    const track = new Track();
    const children = [
        new Clip("before", null, frames(0, 3, 24)),
        new Gap(time(3, 24)),
        new Gap(time(3, 24)),
    ] as const;
    track.set_children(children);
    for (const [replacement, outcome] of [
        [track, Outcome.OBJECT_CYCLE],
        [children[1], Outcome.CHILD_ALREADY_PARENTED],
    ] as const) {
        const status = new ErrorStatus();
        algo.remove(track, time(4, 24), true, replacement, status);
        expect(status.outcome).toBe(outcome);
        expect(track.children()).toHaveLength(children.length);
        children.forEach((child, index) => {
            expect(track.children()[index]).toBe(child);
            expect(child.parent()).toBe(track);
        });
    }
});

test("fill respects the visible interval of a trimmed gap", () => {
    for (const [trimStart, frame, visible] of [
        [100, 1, false], [3, 2, false], [3, 3, true], [3, 6, true], [3, 7, false],
    ] as const) {
        const track = new Track();
        track.set_source_range(frames(trimStart, 4, 24));
        const gap = new Gap(time(10, 24));
        track.append_child(gap);
        const clip = new Clip("replacement", null, frames(40, 1, 24));
        const status = new ErrorStatus();
        algo.fill(clip, track, time(frame, 24), ReferencePoint.Source, status);
        if (visible) {
            expect(status.outcome).toBe(Outcome.OK);
            expect(track.child_at_time(time(frame, 24))).toBe(clip);
            assertEqual(track.available_range(), frames(0, 10, 24));
        } else {
            expect(status.outcome).toBe(Outcome.INVALID_TIME_RANGE);
            expect(track.children()).toEqual([gap]);
            expect(track.children()[0]).toBe(gap);
            expect(gap.parent()).toBe(track);
            expect(clip.parent()).toBeNull();
        }
    }
});
