/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Adapted the OpenTimelineIO C++ track trimming and stack flattening algorithms for timeline-ts.
 */

import { TimeRange, RationalTime } from "./opentime.js";
import { Composable, Gap, Item, Stack, Track, Transition } from "./schema.js";
import { ErrorStatus, Outcome, report, is_error } from "./errorStatus.js";

export function track_trimmed_to_range(input: Track, trim: TimeRange, status?: ErrorStatus): Track | null {
    const track = input.clone(status);
    if (!track) return null;
    const ranges = track.range_of_all_children(status);
    if (is_error(status)) return null;
    for (const [index, child] of [...track.children().entries()].reverse()) {
        const range = ranges.get(child);
        if (!range) {
            report(status, Outcome.CANNOT_COMPUTE_AVAILABLE_RANGE);
            return null;
        }
        if (!trim.intersects(range)) track.remove_child(index);
        else if (!trim.contains(range)) {
            if (!(child instanceof Item)) {
                report(
                    status,
                    child instanceof Transition ? Outcome.CANNOT_TRIM_TRANSITION : Outcome.TYPE_MISMATCH,
                );
                return null;
            }
            let source = child.trimmed_range(status);
            if (trim.start_time().gt(range.start_time())) {
                const delta = trim.start_time().subtract(range.start_time());
                source = new TimeRange(source.start_time().add(delta), source.duration().subtract(delta));
            }
            if (trim.end_time_exclusive().lt(range.end_time_exclusive())) {
                const delta = range.end_time_exclusive().subtract(trim.end_time_exclusive());
                source = new TimeRange(source.start_time(), source.duration().subtract(delta));
            }
            child.set_source_range(source);
        }
    }
    return track;
}

export function flatten_stack(input: Stack | readonly Track[], status = new ErrorStatus()): Track | null {
    const tracks: Track[] = [];
    let duration = new RationalTime();
    for (const track of input instanceof Stack ? input.children() : input) {
        if (!(track instanceof Track)) {
            report(status, Outcome.TYPE_MISMATCH);
            return null;
        }
        if (input instanceof Stack && !track.enabled()) continue;
        tracks.push(track);
        const length = track.duration(status);
        if (is_error(status)) return null;
        if (duration.lt(length)) duration = length;
    }
    for (const [i, track] of tracks.entries()) {
        const length = track.duration(status);
        if (length.lt(duration)) {
            const copy = track.clone(status);
            if (!copy) return null;
            copy.append_child(new Gap(duration.subtract(length)));
            tracks[i] = copy;
        }
    }
    const flat = new Track("Flattened");
    function appendLayer(i: number, trim?: TimeRange): boolean {
        const layer = tracks[i];
        if (!layer) return true;
        const track = trim ? track_trimmed_to_range(layer, trim, status) : layer;
        if (!track) return false;
        const ranges = track.range_of_all_children(status);
        for (const child of track.children()) {
            if (!(child instanceof Item || child instanceof Transition))
                return report(status, Outcome.TYPE_MISMATCH);
            if (child instanceof Transition || child.visible() || i === 0) {
                const clone: Composable | null = child.clone(status);
                if (!clone || !flat.append_child(clone, status)) return false;
            } else {
                let range = ranges.get(child)!;
                if (trim) range = new TimeRange(range.start_time().add(trim.start_time()), range.duration());
                if (!appendLayer(i - 1, range)) return false;
            }
        }
        return !is_error(status);
    }
    return appendLayer(tracks.length - 1) ? flat : null;
}
