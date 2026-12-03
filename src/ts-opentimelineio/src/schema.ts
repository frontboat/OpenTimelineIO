/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Ported the OpenTimelineIO C++ timeline and composition classes to TypeScript for timeline-ts.
 */

import { defineSchema } from "./schemaDescriptor.js";
import { RationalTime, TimeRange } from "./opentime.js";
import { Box2d, Color } from "./color.js";
import { ErrorStatus, Outcome, is_error, report } from "./errorStatus.js";
import {
    SerializableObject,
    SerializableObjectWithMetadata,
    Effect,
    Marker,
    MediaReference,
    MissingReference,
    type AnyDictionary,
    type Class,
} from "./objects.js";
export * from "./objects.js";

const parents = new WeakMap<Composable, Composition>();
export class Composable extends SerializableObjectWithMetadata {
    static {
        defineSchema(this, "Composable", 1);
    }

    parent(): Composition | null {
        return parents.get(this) ?? null;
    }
    visible() {
        return true;
    }
    overlapping() {
        return false;
    }
    duration(status?: ErrorStatus): RationalTime {
        report(
            status,
            Outcome.OBJECT_WITHOUT_DURATION,
            "Cannot determine duration from this kind of object",
            this,
        );
        return new RationalTime();
    }
    available_image_bounds(status?: ErrorStatus): Box2d | null {
        report(status, Outcome.NOT_IMPLEMENTED);
        return null;
    }
}
export class Transition extends Composable {
    static {
        defineSchema(this, "Transition", 1);
    }

    static readonly Type = { SMPTE_Dissolve: "SMPTE_Dissolve", Custom: "Custom_Transition" };
    constructor(
        name = "",
        private _transition_type = "",
        private _in_offset = new RationalTime(),
        private _out_offset = new RationalTime(),
        metadata: AnyDictionary = {},
        private _enabled = true,
    ) {
        super(name, metadata);
    }
    override overlapping() {
        return true;
    }
    override duration() {
        return this._in_offset.add(this._out_offset);
    }
    in_offset() {
        return this._in_offset;
    }
    out_offset() {
        return this._out_offset;
    }
    set_in_offset(value: RationalTime) {
        this._in_offset = value;
    }
    set_out_offset(value: RationalTime) {
        this._out_offset = value;
    }
    enabled() {
        return this._enabled;
    }
    set_enabled(value: boolean) {
        this._enabled = value;
    }
    transition_type() {
        return this._transition_type;
    }
    set_transition_type(value: string) {
        this._transition_type = value;
    }
    range_in_parent(status?: ErrorStatus) {
        if (!this.parent())
            report(
                status,
                Outcome.NOT_A_CHILD,
                "cannot compute range in parent because item has no parent",
                this,
            );
        return this.parent()?.range_of_child(this, status) ?? null;
    }
    trimmed_range_in_parent(status?: ErrorStatus) {
        if (!this.parent())
            report(
                status,
                Outcome.NOT_A_CHILD,
                "cannot compute trimmed range in parent because item has no parent",
                this,
            );
        return this.parent()?.trimmed_range_of_child(this, status) ?? null;
    }
}
export class Item extends Composable {
    static {
        defineSchema(this, "Item", 1);
    }

    constructor(
        name = "",
        private _source_range: TimeRange | null = null,
        metadata: AnyDictionary = {},
        private _effects: Effect[] = [],
        private _markers: Marker[] = [],
        private _enabled = true,
        private _color: Color | null = null,
    ) {
        super(name, metadata);
        this.set_color(_color);
        this._effects = [..._effects];
        this._markers = [..._markers];
    }
    source_range() {
        return this._source_range;
    }
    set_source_range(value: TimeRange | null) {
        this._source_range = value;
    }
    effects() {
        return this._effects;
    }
    markers() {
        return this._markers;
    }
    enabled() {
        return this._enabled;
    }
    set_enabled(value: boolean) {
        this._enabled = value;
    }
    color() {
        return this._color && new Color(this._color);
    }
    set_color(value: Color | null) {
        this._color = value && new Color(value);
    }
    override visible() {
        return this._enabled;
    }
    available_range(status?: ErrorStatus): TimeRange {
        report(status, Outcome.NOT_IMPLEMENTED);
        return new TimeRange();
    }
    trimmed_range(status?: ErrorStatus) {
        return this._source_range ?? this.available_range(status);
    }
    override duration(status?: ErrorStatus) {
        return this.trimmed_range(status).duration();
    }
    range_in_parent(status?: ErrorStatus) {
        if (!this.parent()) report(status, Outcome.NOT_A_CHILD, undefined, this);
        return this.parent()?.range_of_child(this, status) ?? new TimeRange();
    }
    trimmed_range_in_parent(status?: ErrorStatus) {
        if (!this.parent()) report(status, Outcome.NOT_A_CHILD, undefined, this);
        return this.parent()?.trimmed_range_of_child(this, status) ?? null;
    }
    visible_range(status?: ErrorStatus) {
        let range = this.trimmed_range(status);
        const [head, tail] = this.parent()?.handles_of_child(this, status) ?? [];
        if (head) range = new TimeRange(range.start_time().subtract(head), range.duration().add(head));
        return tail ? range.duration_extended_by(tail) : range;
    }
    transformed_time(time: RationalTime, to: Item | null, status?: ErrorStatus) {
        if (!to) return time;
        let ancestor: Item = this;
        while (ancestor !== to && ancestor.parent()) {
            time = time
                .subtract(ancestor.trimmed_range(status).start_time())
                .add(ancestor.range_in_parent(status).start_time());
            ancestor = ancestor.parent()!;
        }
        for (let item = to; item !== ancestor; item = item.parent()!) {
            if (!item.parent()) {
                report(status, Outcome.NOT_DESCENDED_FROM);
                return new RationalTime();
            }
            time = time
                .add(item.trimmed_range(status).start_time())
                .subtract(item.range_in_parent(status).start_time());
        }
        return time;
    }
    transformed_time_range(range: TimeRange, to: Item | null, status?: ErrorStatus) {
        return new TimeRange(this.transformed_time(range.start_time(), to, status), range.duration());
    }
}
export class Gap extends Item {
    static {
        defineSchema(this, "Gap", 1);
    }

    constructor(
        range: TimeRange | RationalTime = new TimeRange(),
        name = "",
        effects: Effect[] = [],
        markers: Marker[] = [],
        metadata: AnyDictionary = {},
    ) {
        super(
            name,
            range instanceof RationalTime ? new TimeRange(new RationalTime(0, range.rate()), range) : range,
            metadata,
            effects,
            markers,
        );
    }
    override visible() {
        return false;
    }
}
export class Clip extends Item {
    static {
        defineSchema(this, "Clip", 2);
    }

    static readonly default_media_key = "DEFAULT_MEDIA";
    private _media_references: Record<string, MediaReference> = Object.create(null);
    constructor(
        name = "",
        reference: MediaReference | null = null,
        range: TimeRange | null = null,
        metadata: AnyDictionary = {},
        effects: Effect[] = [],
        markers: Marker[] = [],
        private _active_media_reference_key = Clip.default_media_key,
        color: Color | null = null,
    ) {
        super(name, range, metadata, effects, markers, true, color);
        this.set_media_reference(reference);
    }
    media_reference(): MediaReference | null {
        return this._media_references[this._active_media_reference_key] ?? null;
    }
    set_media_reference(value: MediaReference | null) {
        this._media_references[this._active_media_reference_key] = value ?? new MissingReference();
    }
    media_references() {
        return { ...this._media_references };
    }
    active_media_reference_key() {
        return this._active_media_reference_key;
    }
    private validKey(refs: AnyDictionary, key: string, status?: ErrorStatus) {
        if (Object.hasOwn(refs, "")) return report(status, Outcome.MEDIA_REFERENCES_CONTAIN_EMPTY_KEY);
        return Object.hasOwn(refs, key) || report(status, Outcome.MEDIA_REFERENCES_DO_NOT_CONTAIN_ACTIVE_KEY);
    }
    set_active_media_reference_key(key: string, status?: ErrorStatus) {
        if (this.validKey(this._media_references, key, status)) this._active_media_reference_key = key;
    }
    set_media_references(refs: Record<string, MediaReference | null>, key: string, status?: ErrorStatus) {
        if (!this.validKey(refs, key, status)) return;
        this._media_references = Object.assign(
            Object.create(null),
            Object.fromEntries(Object.entries(refs).map(([k, v]) => [k, v ?? new MissingReference()])),
        );
        this._active_media_reference_key = key;
    }
    override available_range(status?: ErrorStatus) {
        const range = this.media_reference()?.available_range();
        if (!range)
            report(
                status,
                Outcome.CANNOT_COMPUTE_AVAILABLE_RANGE,
                "No available_range set on media reference on clip",
                this,
            );
        return range ?? new TimeRange();
    }
    override available_image_bounds(status?: ErrorStatus) {
        const box = this.media_reference()?.available_image_bounds();
        if (!box)
            report(
                status,
                Outcome.CANNOT_COMPUTE_BOUNDS,
                "No image bounds set on media reference on clip",
                this,
            );
        return box ?? null;
    }
}

export class Composition extends Item {
    static {
        defineSchema(this, "Composition", 1);
    }

    protected _children: Composable[] = [];
    constructor(
        name = "",
        range: TimeRange | null = null,
        metadata: AnyDictionary = {},
        effects: Effect[] = [],
        markers: Marker[] = [],
        color: Color | null = null,
    ) {
        super(name, range, metadata, effects, markers, true, color);
    }
    composition_kind() {
        return "Composition";
    }
    children(): readonly Composable[] {
        return this._children.slice();
    }
    clear_children() {
        for (const child of this._children) parents.delete(child);
        this._children = [];
    }
    private canAdopt(child: Composable, status?: ErrorStatus) {
        if (child.parent()) return report(status, Outcome.CHILD_ALREADY_PARENTED);
        if (child === this || (child instanceof Composition && child.is_parent_of(this)))
            return report(status, Outcome.OBJECT_CYCLE);
        return true;
    }
    set_children(children: readonly Composable[], status?: ErrorStatus) {
        if (new Set(children).size !== children.length) return report(status, Outcome.CHILD_ALREADY_PARENTED);
        if (!children.every((child) => this.canAdopt(child, status))) return false;
        this.clear_children();
        this._children = [...children];
        for (const child of children) parents.set(child, this);
        return true;
    }
    insert_child(index: number, child: Composable, status?: ErrorStatus) {
        if (!this.canAdopt(child, status)) return false;
        this._children.splice(index, 0, child);
        parents.set(child, this);
        return true;
    }
    append_child(child: Composable, status?: ErrorStatus) {
        return this.insert_child(this._children.length, child, status);
    }
    set_child(index: number, child: Composable, status?: ErrorStatus) {
        const prev = this._children.at(index);
        if (!prev) return report(status, Outcome.ILLEGAL_INDEX);
        if (prev === child) return true;
        if (!this.canAdopt(child, status)) return false;
        parents.delete(prev);
        this._children.splice(index, 1, child);
        parents.set(child, this);
        return true;
    }
    remove_child(index: number, status?: ErrorStatus) {
        const child = this._children.at(index);
        if (!child) return report(status, Outcome.ILLEGAL_INDEX);
        parents.delete(child);
        this._children.splice(index, 1);
        return true;
    }
    index_of_child(child: Composable, status?: ErrorStatus) {
        const index = this._children.indexOf(child);
        if (index < 0) report(status, Outcome.NOT_A_CHILD_OF);
        return index;
    }
    has_child(child: Composable) {
        return this._children.includes(child);
    }
    is_parent_of(child: Composable) {
        for (let p = child.parent(); p; p = p.parent()) if (p === this) return true;
        return false;
    }
    has_clips(): boolean {
        return this._children.some((c) => c instanceof Clip || (c instanceof Composition && c.has_clips()));
    }
    handles_of_child(_child: Composable, _status?: ErrorStatus): [RationalTime | null, RationalTime | null] {
        return [null, null];
    }
    range_of_child_at_index(_index: number, status?: ErrorStatus): TimeRange {
        report(status, Outcome.NOT_IMPLEMENTED);
        return new TimeRange();
    }
    trimmed_range_of_child_at_index(_index: number, status?: ErrorStatus): TimeRange {
        report(status, Outcome.NOT_IMPLEMENTED);
        return new TimeRange();
    }
    range_of_all_children(status?: ErrorStatus): Map<Composable, TimeRange> {
        report(status, Outcome.NOT_IMPLEMENTED);
        return new Map();
    }
    private descendantRange(child: Composable, trimmed: boolean, status?: ErrorStatus): TimeRange {
        if (!this.is_parent_of(child)) {
            report(status, Outcome.NOT_DESCENDED_FROM);
            return new TimeRange();
        }
        let result: TimeRange | undefined;
        while (child !== this) {
            const parent = child.parent()!,
                index = parent.index_of_child(child);
            const range = trimmed
                ? parent.trimmed_range_of_child_at_index(index, status)
                : parent.range_of_child_at_index(index, status);
            if (is_error(status)) return new TimeRange();
            result = result
                ? new TimeRange(result.start_time().add(range.start_time()), result.duration())
                : range;
            child = parent;
        }
        return result!;
    }
    range_of_child(child: Composable, status?: ErrorStatus) {
        return this.descendantRange(child, false, status);
    }
    trimmed_range_of_child(child: Composable, status?: ErrorStatus): TimeRange | null {
        const range = this.descendantRange(child, true, status),
            source = this.source_range();
        if (!source || is_error(status)) return range;
        const start = maxTime(source.start_time(), range.start_time());
        const end = minTime(source.end_time_exclusive(), range.end_time_exclusive());
        return end.lt(start) ? null : new TimeRange(start, end.subtract(start));
    }
    trim_child_range(child: TimeRange): TimeRange | null {
        const sr = this.source_range();
        if (!sr) return child;
        if (
            sr.start_time().gte(child.end_time_exclusive()) ||
            sr.end_time_exclusive().lte(child.start_time())
        )
            return null;
        if (child.start_time().lt(sr.start_time()))
            child = TimeRange.range_from_start_end_time(sr.start_time(), child.end_time_exclusive());
        if (child.end_time_exclusive().gt(sr.end_time_exclusive()))
            child = TimeRange.range_from_start_end_time(child.start_time(), sr.end_time_exclusive());
        return child;
    }
    children_in_range(range: TimeRange, status?: ErrorStatus): Composable[] {
        const map = this.range_of_all_children(status);
        if (is_error(status)) return [];
        return this.candidates(map, range.start_time(), range.end_time_inclusive(), true);
    }
    private candidates(
        map: Map<Composable, TimeRange>,
        start: RationalTime,
        end: RationalTime,
        inclusive: boolean,
    ) {
        const boundary = (low: number, precedes: (r: TimeRange) => boolean) => {
            let high = this._children.length;
            while (low < high) {
                const mid = Math.floor((low + high) / 2);
                const child = this._children[mid]!;
                const range = map.get(child) ?? new TimeRange();
                if (precedes(range)) low = mid + 1;
                else high = mid;
            }
            return low;
        };
        const first = boundary(0, (r) =>
            (inclusive ? r.end_time_inclusive() : r.end_time_exclusive()).lt(start),
        );
        const last = boundary(first, (r) => !end.lt(r.start_time()));
        return this._children.slice(first, last);
    }
    child_at_time(time: RationalTime, status?: ErrorStatus, shallow = false): Composable | null {
        const map = this.range_of_all_children(status);
        if (is_error(status)) return null;
        const child = this.candidates(map, time, time, false).find((c) => map.get(c)?.contains(time));
        if (!shallow && child instanceof Composition)
            return child.child_at_time(this.transformed_time(time, child, status), status);
        return child ?? null;
    }
    find_children(
        type?: undefined,
        status?: ErrorStatus,
        range?: TimeRange | null,
        shallow?: boolean,
    ): Composable[];
    find_children<T extends Composable>(
        type: Class<T>,
        status?: ErrorStatus,
        range?: TimeRange | null,
        shallow?: boolean,
    ): T[];
    find_children(
        type: Class<Composable> = Composable,
        status?: ErrorStatus,
        range?: TimeRange | null,
        shallow = false,
    ): Composable[] {
        const result: Composable[] = [];
        for (const child of range ? this.children_in_range(range, status) : this._children) {
            if (child instanceof type) result.push(child);
            if (!shallow && child instanceof Composition)
                result.push(
                    ...child.find_children(
                        type,
                        status,
                        range && this.transformed_time_range(range, child, status),
                    ),
                );
        }
        return result;
    }
    find_clips(status?: ErrorStatus, range?: TimeRange | null, shallow = false) {
        return this.find_children(Clip, status, range, shallow);
    }
}
const maxTime = (a: RationalTime, b: RationalTime) => (a.lt(b) ? b : a);
const minTime = (a: RationalTime, b: RationalTime) => (b.lt(a) ? b : a);
function imageBounds(clips: Clip[], status?: ErrorStatus) {
    let result: Box2d | null = null;
    for (const clip of clips) {
        const bounds = clip.available_image_bounds(status);
        if (is_error(status)) return null;
        if (bounds) {
            result ??= new Box2d();
            result.extendBy(bounds);
        }
    }
    return result;
}
export enum NeighborGapPolicy {
    never,
    around_transitions,
}
export class Track extends Composition {
    static {
        defineSchema(this, "Track", 1);
    }

    static readonly Kind = { video: "Video", audio: "Audio" };
    static readonly NeighborGapPolicy = NeighborGapPolicy;
    constructor(
        name = "",
        range: TimeRange | null = null,
        private _kind = Track.Kind.video,
        metadata: AnyDictionary = {},
        color: Color | null = null,
    ) {
        super(name, range, metadata, [], [], color);
    }
    kind() {
        return this._kind;
    }
    set_kind(value: string) {
        this._kind = value;
    }
    override composition_kind() {
        return "Track";
    }
    override range_of_child_at_index(index: number, status?: ErrorStatus) {
        const child = this._children.at(index);
        if (!child) {
            report(status, Outcome.ILLEGAL_INDEX);
            return new TimeRange();
        }
        const duration = child.duration(status);
        if (is_error(status)) return new TimeRange();
        let start = new RationalTime(0, duration.rate());
        for (const prev of this._children.slice(0, index))
            if (!prev.overlapping()) start = start.add(prev.duration(status));
        if (is_error(status)) return new TimeRange();
        if (child instanceof Transition) start = start.subtract(child.in_offset());
        return new TimeRange(start, duration);
    }
    override range_of_all_children(status?: ErrorStatus) {
        const ranges = new Map<Composable, TimeRange>(),
            first = this._children[0];
        let end = new RationalTime(
            0,
            first instanceof Transition ? first.in_offset().rate() : first?.duration(status).rate(),
        );
        for (const child of this._children) {
            if (child instanceof Transition)
                ranges.set(child, new TimeRange(end.subtract(child.in_offset()), child.duration()));
            else if (child instanceof Item) {
                const range = new TimeRange(end, child.duration(status));
                ranges.set(child, range);
                end = range.end_time_exclusive();
            }
            if (is_error(status)) break;
        }
        return ranges;
    }
    override trimmed_range_of_child_at_index(index: number, status?: ErrorStatus) {
        const full = this.range_of_child_at_index(index, status);
        if (is_error(status)) return full;
        const range = this.trim_child_range(full);
        if (!range) report(status, Outcome.INVALID_TIME_RANGE);
        return range ?? new TimeRange();
    }
    override available_range(status?: ErrorStatus) {
        let duration = new RationalTime();
        for (const child of this._children)
            if (child instanceof Item) {
                duration = duration.add(child.duration(status));
                if (is_error(status)) return new TimeRange();
            }
        const first = this._children[0],
            last = this._children.at(-1);
        if (first instanceof Transition) duration = duration.add(first.in_offset());
        if (last instanceof Transition) duration = duration.add(last.out_offset());
        return new TimeRange(new RationalTime(0, duration.rate()), duration);
    }
    neighbors_of(
        child: Composable,
        status?: ErrorStatus,
        policy = NeighborGapPolicy.never,
    ): [Composable | null, Composable | null] {
        const i = this.index_of_child(child, status);
        if (i < 0) return [null, null];
        const gaps = policy === NeighborGapPolicy.around_transitions && child instanceof Transition;
        return [
            this._children[i - 1] ?? (gaps ? new Gap(child.in_offset()) : null),
            this._children[i + 1] ?? (gaps ? new Gap(child.out_offset()) : null),
        ];
    }
    override handles_of_child(child: Composable, status?: ErrorStatus): [RationalTime | null, RationalTime | null] {
        const [before, after] = this.neighbors_of(child, status);
        return [
            before instanceof Transition ? before.in_offset() : null,
            after instanceof Transition ? after.out_offset() : null,
        ];
    }
    override available_image_bounds(status?: ErrorStatus) {
        return imageBounds(
            this._children.filter((c) => c instanceof Clip),
            status,
        );
    }
}
export class Stack extends Composition {
    static {
        defineSchema(this, "Stack", 1);
    }

    override composition_kind() {
        return "Stack";
    }
    override range_of_child_at_index(index: number, status?: ErrorStatus) {
        const child = this._children.at(index);
        if (!child) {
            report(status, Outcome.ILLEGAL_INDEX);
            return new TimeRange();
        }
        const duration = child.duration(status);
        return new TimeRange(new RationalTime(0, duration.rate()), duration);
    }
    override trimmed_range_of_child_at_index(index: number, status?: ErrorStatus) {
        const range = this.range_of_child_at_index(index, status),
            sr = this.source_range();
        return sr ? new TimeRange(sr.start_time(), minTime(range.duration(), sr.duration())) : range;
    }
    override range_of_all_children(status?: ErrorStatus) {
        return new Map(this._children.map((c, i) => [c, this.range_of_child_at_index(i, status)]));
    }
    override children_in_range(range: TimeRange, status?: ErrorStatus) {
        return this._children.filter(
            (c) => c instanceof Item && c.trimmed_range_in_parent(status)?.intersects(range),
        );
    }
    override available_range(status?: ErrorStatus) {
        const duration =
            this._children
                .map((c) => c.duration(status))
                .reduce<RationalTime | null>((max, d) => (max ? maxTime(max, d) : d), null) ??
            new RationalTime();
        return new TimeRange(new RationalTime(0, duration.rate()), duration);
    }
    override available_image_bounds(status?: ErrorStatus) {
        return imageBounds(this.find_clips(status), status);
    }
}
export class Timeline extends SerializableObjectWithMetadata {
    static {
        defineSchema(this, "Timeline", 1);
    }

    private _tracks = new Stack("tracks");
    constructor(
        name = "",
        private _global_start_time: RationalTime | null = null,
        metadata: AnyDictionary = {},
    ) {
        super(name, metadata);
    }
    tracks() {
        return this._tracks;
    }
    set_tracks(value: Stack | null) {
        this._tracks = value ?? new Stack("tracks");
    }
    global_start_time() {
        return this._global_start_time;
    }
    set_global_start_time(value: RationalTime | null) {
        this._global_start_time = value;
    }
    duration(status?: ErrorStatus) {
        return this._tracks.duration(status);
    }
    range_of_child(child: Composable, status?: ErrorStatus) {
        return this._tracks.range_of_child(child, status);
    }
    audio_tracks() {
        return this._tracks
            .children()
            .filter((c): c is Track => c instanceof Track && c.kind() === Track.Kind.audio);
    }
    video_tracks() {
        return this._tracks
            .children()
            .filter((c): c is Track => c instanceof Track && c.kind() === Track.Kind.video);
    }
    available_image_bounds(status?: ErrorStatus) {
        return this._tracks.available_image_bounds(status);
    }
    find_children(
        type?: undefined,
        status?: ErrorStatus,
        range?: TimeRange | null,
        shallow?: boolean,
    ): Composable[];
    find_children<T extends Composable>(
        type: Class<T>,
        status?: ErrorStatus,
        range?: TimeRange | null,
        shallow?: boolean,
    ): T[];
    find_children(
        type: Class<Composable> = Composable,
        status?: ErrorStatus,
        range?: TimeRange | null,
        shallow = false,
    ): Composable[] {
        return this._tracks.find_children(type, status, range, shallow);
    }
    find_clips(status?: ErrorStatus, range?: TimeRange | null, shallow = false) {
        return this._tracks.find_clips(status, range, shallow);
    }
}
export class SerializableCollection extends SerializableObjectWithMetadata {
    static {
        defineSchema(this, "SerializableCollection", 1);
    }

    constructor(
        name = "",
        private _children: SerializableObject[] = [],
        metadata: AnyDictionary = {},
    ) {
        super(name, metadata);
        this._children = [..._children];
    }
    children() {
        return this._children;
    }
    set_children(children: SerializableObject[]) {
        this._children = [...children];
    }
    clear_children() {
        this._children.length = 0;
    }
    insert_child(index: number, child: SerializableObject) {
        this._children.splice(index, 0, child);
    }
    set_child(index: number, child: SerializableObject, status?: ErrorStatus) {
        if (!this._children.at(index)) return report(status, Outcome.ILLEGAL_INDEX);
        this._children.splice(index, 1, child);
        return true;
    }
    remove_child(index: number, status?: ErrorStatus) {
        if (!this._children.at(index)) return report(status, Outcome.ILLEGAL_INDEX);
        this._children.splice(index, 1);
        return true;
    }
    find_children(
        type?: undefined,
        status?: ErrorStatus,
        range?: TimeRange | null,
        shallow?: boolean,
    ): Composable[];
    find_children<T extends SerializableObject>(
        type: Class<T>,
        status?: ErrorStatus,
        range?: TimeRange | null,
        shallow?: boolean,
    ): T[];
    find_children(
        type: Class<SerializableObject> = Composable,
        status?: ErrorStatus,
        range?: TimeRange | null,
        shallow = false,
    ): SerializableObject[] {
        const result: SerializableObject[] = [];
        for (const child of this._children) {
            if (child instanceof type) result.push(child);
            if (shallow) continue;
            if (child instanceof SerializableCollection)
                result.push(...child.find_children(type, status, range));
            else if (child instanceof Composition || child instanceof Timeline) {
                for (const sub of child.find_children(Composable, status, range))
                    if (sub instanceof type) result.push(sub);
            }
        }
        return result;
    }
    find_clips(status?: ErrorStatus, range?: TimeRange | null, shallow = false) {
        return this.find_children(Clip, status, range, shallow);
    }
}
