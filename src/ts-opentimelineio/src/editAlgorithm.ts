/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Ported the OpenTimelineIO C++ edit algorithms in src/opentimelineio/algo/editAlgorithm.cpp to TypeScript for timeline-ts.
 */

import { RationalTime, TimeRange } from "./opentime.js";
import { Gap, Item, type Composition, Track, Transition, LinearTimeWarp } from "./schema.js";
import { Outcome, type ErrorStatus, report } from "./errorStatus.js";

const zero = (t: RationalTime) => Math.abs(t.value()) <= 5.82077e-11;
const fromEnds = TimeRange.range_from_start_end_time;
export enum ReferencePoint {
    Source,
    Sequence,
    Fit,
}

export function slip(item: Item, delta: RationalTime) {
    const range = item.trimmed_range(),
        available = item.available_range();
    let start = range.start_time().add(delta);
    if (!zero(available.duration())) {
        if (start.lt(available.start_time())) start = available.start_time();
        else if (start.add(range.duration()).gt(available.end_time_exclusive()))
            start = available.end_time_exclusive().subtract(range.duration());
    }
    item.set_source_range(new TimeRange(start, range.duration()));
}
export function slide(item: Item, delta: RationalTime) {
    const parent = item.parent();
    if (!parent || !delta.value()) return;
    const i = parent.index_of_child(item),
        prev = parent.children()[i - 1];
    if (!(prev instanceof Item)) return;
    const range = prev.trimmed_range(),
        available = prev.available_range().duration();
    if (delta.value() < 0 && range.duration().lte(delta.negate())) return;
    let duration = range.duration().add(delta);
    if (delta.value() > 0 && !zero(available) && duration.gt(available)) duration = available;
    prev.set_source_range(new TimeRange(range.start_time(), duration));
}
export function ripple(item: Item, delta_in: RationalTime, delta_out: RationalTime, status?: ErrorStatus) {
    report(status, Outcome.OK);
    const range = item.trimmed_range(),
        origin = new RationalTime(0, range.start_time().rate());
    let start = range.start_time(),
        end = range.end_time_exclusive();
    if (delta_in.value()) {
        start = start.add(delta_in);
        if (start.lt(origin)) start = origin;
        else if (start.gte(end)) start = end.subtract(new RationalTime(1, origin.rate()));
    }
    if (delta_out.value()) {
        const avail = item.available_range().duration();
        if (delta_out.value() > 0 && !zero(avail) && range.duration().add(delta_out).gt(avail))
            delta_out = avail.subtract(range.duration());
        end = end.add(delta_out);
    }
    item.set_source_range(fromEnds(start, end));
}
export function roll(item: Item, delta_in: RationalTime, delta_out: RationalTime, status?: ErrorStatus) {
    const parent = item.parent();
    if (!parent) {
        report(status, Outcome.NOT_A_CHILD_OF);
        return;
    }
    const i = parent.index_of_child(item),
        children = parent.children(),
        range = item.trimmed_range();
    let start = range.start_time(),
        end = range.end_time_exclusive();
    const prev = children[i - 1],
        next = children[i + 1];
    if (delta_in.value()) {
        if (delta_in.negate().gt(start)) delta_in = start.negate();
        if (prev instanceof Item) {
            const r = prev.trimmed_range();
            if (r.duration().lte(delta_in.negate()))
                delta_in = new RationalTime(1, r.duration().rate()).subtract(r.duration());
            prev.set_source_range(r.duration_extended_by(delta_in));
        }
        start = start.add(delta_in);
        const available = item.available_range();
        if (!zero(available.duration()) && start.lt(available.start_time())) start = available.start_time();
    }
    if (delta_out.value() && next instanceof Item) {
        const r = next.trimmed_range(),
            avail = next.available_range();
        const minimum = zero(avail.duration())
            ? new RationalTime(0, r.start_time().rate())
            : avail.start_time();
        if (r.start_time().add(delta_out).lt(minimum)) delta_out = minimum.subtract(r.start_time());
        if (delta_out.gte(r.duration()))
            delta_out = r.duration().subtract(new RationalTime(1, r.duration().rate()));
        end = end.add(delta_out);
        next.set_source_range(new TimeRange(r.start_time().add(delta_out), r.duration().subtract(delta_out)));
    }
    item.set_source_range(fromEnds(start, end));
}

export function trim(
    item: Item,
    delta_in: RationalTime,
    delta_out: RationalTime,
    fill_template: Item | null = null,
    status?: ErrorStatus,
) {
    const parent = item.parent();
    if (!parent) {
        report(status, Outcome.NOT_A_CHILD_OF);
        return;
    }
    const i = parent.index_of_child(item),
        children = parent.children();
    const prev = children[i - 1],
        next = children[i + 1],
        range = item.trimmed_range();
    let start = range.start_time(),
        end = range.end_time_exclusive();
    if (delta_out.value() && next) {
        if (next instanceof Gap) {
            end = end.add(delta_out);
            next.set_source_range(next.trimmed_range().duration_extended_by(delta_out.negate()));
        } else if (delta_out.value() < 0) {
            if (!parent.insert_child(i + 1, fill_template ?? new Gap(delta_out.negate()), status)) return;
            end = end.add(delta_out);
        }
    }
    if (delta_in.value()) {
        if (prev instanceof Gap) {
            start = start.add(delta_in);
            prev.set_source_range(prev.trimmed_range().duration_extended_by(delta_in));
        } else if (i > 0 && delta_in.value() > 0) {
            const filler = fill_template && !fill_template.parent() ? fill_template : new Gap(delta_in);
            if (!parent.insert_child(i, filler, status)) return;
            start = start.add(delta_in);
        } else if (i === 0) start = start.add(delta_in);
    }
    item.set_source_range(fromEnds(start, end));
}

export function slice(
    parent: Composition,
    time: RationalTime,
    remove_transitions = true,
    status?: ErrorStatus,
) {
    const item = parent.child_at_time(time, status);
    if (!(item instanceof Item) || !parent.has_child(item)) {
        report(status, Outcome.NOT_AN_ITEM);
        return;
    }
    const range = parent.trimmed_range_of_child_at_index(parent.index_of_child(item));
    const duration = time.subtract(range.start_time());
    if (zero(duration)) return;
    const transitions =
        parent instanceof Track
            ? parent
                  .neighbors_of(item)
                  .filter((t) => t instanceof Transition && parent.trimmed_range_of_child(t)?.contains(time))
            : [];
    if (transitions.length && !remove_transitions) {
        report(status, Outcome.CANNOT_TRIM_TRANSITION);
        return;
    }
    const copy = item.clone(status);
    if (!copy) return;
    for (const t of transitions) parent.remove_child(parent.index_of_child(t!));
    const first = new TimeRange(item.trimmed_range().start_time(), duration);
    item.set_source_range(first);
    const second = new TimeRange(first.end_time_exclusive(), range.duration().subtract(duration));
    if (!zero(second.duration())) {
        copy.set_source_range(second);
        parent.insert_child(parent.index_of_child(item) + 1, copy, status);
    }
}

function removeTransitions(parent: Composition, range: TimeRange) {
    for (const t of parent.find_children(Transition, undefined, range, true))
        parent.remove_child(parent.index_of_child(t));
}

export function insert(
    item: Item,
    parent: Composition,
    time: RationalTime,
    remove_transitions = true,
    fill_template: Item | null = null,
    status?: ErrorStatus,
) {
    if (item.parent()) {
        report(status, Outcome.CHILD_ALREADY_PARENTED);
        return;
    }
    if (remove_transitions) removeTransitions(parent, new TimeRange(time, new RationalTime(1, time.rate())));
    const range = parent.trimmed_range(),
        child = parent.child_at_time(time);
    if (!(child instanceof Item)) {
        if (time.gte(range.end_time_exclusive())) {
            const gap = time.subtract(range.end_time_exclusive());
            if (!zero(gap) && !parent.append_child(fill_template ?? new Gap(gap), status)) return;
            parent.append_child(item, status);
        } else if (time.lt(range.start_time())) parent.insert_child(0, item, status);
        else report(status, Outcome.INTERNAL_ERROR);
        return;
    }
    const i = parent.index_of_child(child, status);
    if (i < 0) return;
    const placement = parent.trimmed_range_of_child_at_index(i),
        duration = time.subtract(placement.start_time());
    if (zero(duration)) {
        parent.insert_child(i, item, status);
        return;
    }
    const copy = child.clone(status);
    if (!copy) return;
    const first = new TimeRange(child.trimmed_range().start_time(), duration);
    child.set_source_range(first);
    parent.insert_child(i + 1, item, status);
    const tail = placement.end_time_exclusive().subtract(time);
    if (!zero(tail)) {
        copy.set_source_range(new TimeRange(first.end_time_exclusive(), tail));
        parent.insert_child(i + 2, copy, status);
    }
}

export function overwrite(
    item: Item,
    parent: Composition,
    range: TimeRange,
    remove_transitions = true,
    fill_template: Item | null = null,
    status?: ErrorStatus,
) {
    if (item.parent()) {
        report(status, Outcome.CHILD_ALREADY_PARENTED);
        return;
    }
    const placement = parent.trimmed_range();
    if (range.start_time().gte(placement.end_time_exclusive())) {
        const gap = range.start_time().subtract(placement.end_time_exclusive());
        if (!zero(gap) && !parent.append_child(fill_template ?? new Gap(gap), status)) return;
        parent.append_child(item, status);
        return;
    }
    if (
        range.start_time().lt(placement.start_time()) &&
        range.end_time_exclusive().lt(placement.start_time())
    ) {
        const gap = placement.start_time().subtract(range.end_time_exclusive());
        if (!zero(gap) && !parent.insert_child(0, fill_template ?? new Gap(gap), status)) return;
        parent.insert_child(0, item, status);
        return;
    }
    if (remove_transitions) removeTransitions(parent, range);
    const items = parent.find_children(Item, status, range, true);
    const first = items[0], last = items.at(-1);
    if (!first || !last) {
        report(status, Outcome.NOT_AN_ITEM);
        return;
    }
    // Keep the child's media on both sides of the parent's trim when splitting it.
    const firstRange = parent.range_of_child(first),
        lastRange = parent.range_of_child(last);
    let index = parent.index_of_child(first);
    const lead = range.start_time().subtract(firstRange.start_time());
    if (first === last && firstRange.contains(range, 0)) {
        const tail = firstRange.duration().subtract(range.duration()).subtract(lead);
        const original = first.trimmed_range();
        const copy = zero(tail) ? null : first.clone(status);
        if (!zero(tail) && !copy) return;
        if (zero(lead)) parent.remove_child(index);
        else {
            first.set_source_range(new TimeRange(original.start_time(), lead));
            index++;
        }
        const fit = first instanceof Gap && item.effects().some((e) => e instanceof LinearTimeWarp);
        if (!fit && range.duration().lt(item.duration()))
            item.set_source_range(new TimeRange(item.trimmed_range().start_time(), range.duration()));
        parent.insert_child(index, item, status);
        if (copy) {
            copy.set_source_range(new TimeRange(original.start_time().add(lead).add(range.duration()), tail));
            parent.insert_child(index + 1, copy, status);
        }
        return;
    }
    if (lead.value() > 0) {
        first.set_source_range(new TimeRange(first.trimmed_range().start_time(), lead));
        items.shift();
        index++;
    }
    if (lastRange.end_time_inclusive().gt(range.end_time_inclusive())) {
        const original = last.trimmed_range();
        const offset =
            first === last ? range.duration() : range.end_time_exclusive().subtract(lastRange.start_time());
        const tail =
            first === last
                ? lastRange.end_time_inclusive().subtract(range.end_time_inclusive()).add(range.start_time())
                : original.duration().subtract(offset);
        last.set_source_range(new TimeRange(original.start_time().add(offset), tail));
        items.pop();
    }
    for (const old of items) parent.remove_child(parent.index_of_child(old));
    item.set_source_range(new TimeRange(item.trimmed_range().start_time(), range.duration()));
    parent.insert_child(index, item, status);
}
export function fill(
    item: Item,
    track: Composition,
    time: RationalTime,
    point = ReferencePoint.Source,
    status?: ErrorStatus,
) {
    const gap = track.child_at_time(time, status, true);
    if (!(gap instanceof Gap)) {
        report(status, Outcome.NOT_A_GAP);
        return;
    }
    const source = item.trimmed_range(),
        gapRange = gap.trimmed_range();
    const placement = track.trimmed_range_of_child(gap);
    if (!placement || !placement.contains(time)) {
        report(status, Outcome.INVALID_TIME_RANGE);
        return;
    }
    const remaining = placement.end_time_exclusive().subtract(time);
    let duration = source.duration();
    if (point === ReferencePoint.Sequence) {
        const copy = item.clone(status);
        if (!copy) return;
        const start = source.start_time().lt(gapRange.start_time())
            ? gapRange.start_time()
            : source.start_time();
        const end = source.end_time_exclusive().gt(gapRange.end_time_exclusive())
            ? gapRange.end_time_exclusive()
            : source.end_time_exclusive();
        copy.set_source_range(fromEnds(start, end));
        duration = copy.duration().gt(remaining) ? remaining : copy.duration();
        item = copy;
    } else if (point === ReferencePoint.Fit) {
        const warp = new LinearTimeWarp(
            item.name(),
            item.name() + "_timeWarp",
            gapRange.duration().to_seconds() / duration.to_seconds(),
        );
        item = new Item(item.name(), source, {}, [...item.effects(), warp]);
        duration = remaining;
    }
    overwrite(item, track, new TimeRange(time, duration), true, null, status);
}
export function remove(
    parent: Composition,
    time: RationalTime,
    fill = true,
    fill_template: Item | null = null,
    status?: ErrorStatus,
) {
    const item = parent.child_at_time(time, status);
    if (!(item instanceof Item) || !parent.has_child(item)) {
        report(status, Outcome.NOT_AN_ITEM);
        return;
    }
    const i = parent.index_of_child(item);
    if (fill && fill_template?.parent()) {
        report(status, Outcome.CHILD_ALREADY_PARENTED);
        return;
    }
    if (fill) parent.set_child(i, fill_template ?? new Gap(item.trimmed_range()), status);
    else parent.remove_child(i, status);
}
