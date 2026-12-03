/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Ported the C++ time types and error handling in src/opentime to TypeScript for timeline-ts.
 */

export enum IsDropFrameRate {
    InferFromRate = -1,
    ForceNo,
    ForceYes,
}
export enum Outcome {
    OK,
    INVALID_TIMECODE_RATE,
    INVALID_TIMECODE_STRING,
    INVALID_TIME_STRING,
    TIMECODE_RATE_MISMATCH,
    NEGATIVE_VALUE,
    INVALID_RATE_FOR_DROP_FRAME_TIMECODE,
}
const messages: Record<Outcome, string> = {
    [Outcome.OK]: "",
    [Outcome.INVALID_TIMECODE_RATE]: "SMPTE timecode does not support this rate",
    [Outcome.INVALID_TIMECODE_STRING]: "string is not a SMPTE timecode string",
    [Outcome.INVALID_TIME_STRING]: "invalid time string",
    [Outcome.TIMECODE_RATE_MISMATCH]: "timecode specifies a frame higher than its rate",
    [Outcome.NEGATIVE_VALUE]: "value cannot be negative here",
    [Outcome.INVALID_RATE_FOR_DROP_FRAME_TIMECODE]: "rate is not valid for drop frame timecode",
};
export class ErrorStatus {
    static readonly Outcome = Outcome;
    static outcome_to_string(outcome: Outcome) {
        return messages[outcome] ?? "unknown/illegal ErrorStatus::Outcome code";
    }
    constructor(
        public outcome = Outcome.OK,
        public details = ErrorStatus.outcome_to_string(outcome),
    ) {}
}

export function is_error(status?: ErrorStatus | null) {
    return status != null && status.outcome !== Outcome.OK;
}

const smpte = [24000 / 1001, 24, 25, 30000 / 1001, 30, 48000 / 1001, 48, 50, 60000 / 1001, 60];
function droppedFrames(rate: number) {
    return rate === 30000 / 1001 ? 2 : rate === 60000 / 1001 ? 4 : 0;
}
const pad = (n: number) => String(n).padStart(2, "0");
function invalid(status: ErrorStatus | undefined, outcome: Outcome, details?: string) {
    if (status) Object.assign(status, new ErrorStatus(outcome, details));
    return new RationalTime(0, -1);
}

export class RationalTime {
    constructor(
        private readonly _value = 0,
        private readonly _rate = 1,
    ) {}
    value() {
        return this._value;
    }
    rate() {
        return this._rate;
    }
    is_valid_time() {
        return this._rate > 0 && !Number.isNaN(this._value);
    }
    is_invalid_time() {
        return !this.is_valid_time();
    }

    value_rescaled_to(target: number | RationalTime) {
        const rate = typeof target === "number" ? target : target._rate;
        if (rate === this._rate) return this._value;
        return this._rate > 0 ? (this._value * rate) / this._rate : 0;
    }
    rescaled_to(target: number | RationalTime) {
        return new RationalTime(
            this.value_rescaled_to(target),
            typeof target === "number" ? target : target._rate,
        );
    }
    add(other: RationalTime) {
        const rate = this._rate < other._rate ? other._rate : this._rate;
        return new RationalTime(this.value_rescaled_to(rate) + other.value_rescaled_to(rate), rate);
    }
    subtract(other: RationalTime) {
        const rate = this._rate < other._rate ? other._rate : this._rate;
        return new RationalTime(this.value_rescaled_to(rate) - other.value_rescaled_to(rate), rate);
    }
    negate() {
        return new RationalTime(-this._value, this._rate);
    }
    equals(other: RationalTime) {
        return this.value_rescaled_to(other) === other._value;
    }
    strictly_equal(other: RationalTime) {
        return this._value === other._value && this._rate === other._rate;
    }
    almost_equal(other: RationalTime, delta = 0) {
        return Math.abs(this.value_rescaled_to(other) - other._value) <= delta;
    }
    gt(other: RationalTime) {
        return this._value / this._rate > other._value / other._rate;
    }
    gte(other: RationalTime) {
        return this._value / this._rate >= other._value / other._rate;
    }
    lt(other: RationalTime) {
        return !this.gte(other);
    }
    lte(other: RationalTime) {
        return !this.gt(other);
    }
    floor() {
        return new RationalTime(Math.floor(this._value), this._rate);
    }
    ceil() {
        return new RationalTime(Math.ceil(this._value), this._rate);
    }
    round() {
        return new RationalTime(Math.sign(this._value) * Math.round(Math.abs(this._value)), this._rate);
    }

    static duration_from_start_end_time(start: RationalTime, end: RationalTime) {
        return new RationalTime(end.value_rescaled_to(start) - start._value, start._rate);
    }
    static duration_from_start_end_time_inclusive(start: RationalTime, end: RationalTime) {
        return new RationalTime(end.value_rescaled_to(start) - start._value + 1, start._rate);
    }
    static from_frames(frame: number, rate: number) {
        return new RationalTime(Math.trunc(frame), rate);
    }
    static from_seconds(seconds: number, rate = 1) {
        return new RationalTime(seconds).rescaled_to(rate);
    }
    to_frames(rate = this._rate) {
        return Math.trunc(this.value_rescaled_to(rate));
    }
    to_seconds() {
        return this.value_rescaled_to(1);
    }
    static is_smpte_timecode_rate(rate: number) {
        return smpte.includes(rate);
    }
    static nearest_smpte_timecode_rate(rate: number) {
        let closest = 0,
            distance = Number.MAX_VALUE;
        for (const candidate of smpte) {
            const diff = Math.abs(candidate - rate);
            if (diff >= distance) continue;
            closest = candidate;
            distance = diff;
        }
        return closest;
    }
    static is_valid_timecode_rate = RationalTime.is_smpte_timecode_rate;
    static nearest_valid_timecode_rate = RationalTime.nearest_smpte_timecode_rate;

    static from_timecode(code: string, rate: number, status?: ErrorStatus) {
        if (!smpte.includes(rate)) return invalid(status, Outcome.INVALID_TIMECODE_RATE);
        const drop = code.includes(";") ? droppedFrames(rate) : 0;
        if (!drop && code.includes(";"))
            return invalid(
                status,
                Outcome.INVALID_RATE_FOR_DROP_FRAME_TIMECODE,
                `Timecode '${code}' indicates drop frame rate due to the ';' frame divider. Passed in rate ${rate} is not a valid drop frame rate.`,
            );
        const field = (offset: number) => parseInt(code.slice(offset, offset + 2), 10);
        const hours = field(0), minutes = field(3), seconds = field(6), frames = field(9);
        if ([hours, minutes, seconds, frames].some(Number.isNaN))
            return invalid(
                status,
                Outcome.INVALID_TIMECODE_STRING,
                `Input timecode '${code}' is an invalid timecode`,
            );
        const fps = Math.ceil(rate);
        if (frames >= fps)
            return invalid(
                status,
                Outcome.TIMECODE_RATE_MISMATCH,
                `Frame rate mismatch.  Timecode '${code}' has frames beyond ${fps - 1}`,
            );
        const mins = hours * 60 + minutes;
        return new RationalTime(
            (mins * 60 + seconds) * fps + frames - drop * (mins - Math.trunc(mins / 10)),
            rate,
        );
    }
    static from_time_string(input: string, rate: number, status?: ErrorStatus) {
        const fail = (reason: Outcome) => invalid(status, reason, `Error: '${input}' - ${messages[reason]}`);
        if (!smpte.includes(rate)) return fail(Outcome.INVALID_TIMECODE_RATE);
        // Match the C++ parser. Read from right to left. Add seconds first, then minutes, then hours.
        let seconds = 0,
            radix = 0,
            previousEnd: number | null = input.length;
        function decimal(start: number, end: number) {
            const field = input.slice(start, end);
            const match = /^(\d*)(?:\.(\d*))?/.exec(field)!;
            const integer = BigInt(match[1] ?? "");
            if (integer > 0xffffffffffffffffn || BigInt(Number(integer)) !== integer) return NaN;
            if (match[0].length < field.length && !match[0].includes(".")) return NaN;
            let value = Number(integer),
                place = 0.1;
            for (const digit of match[2] ?? "") {
                value += Number(digit) * place;
                place *= 0.1;
            }
            return value;
        }
        for (let current = input.length; current >= 0; current--) {
            const c = input.charAt(current);
            if (c === ":") {
                const next = input[current + 1];
                if (next !== undefined && next !== ":") {
                    if (!/[0-9]/.test(next)) return fail(Outcome.INVALID_TIME_STRING);
                    const value = decimal(current + 1, previousEnd! + 1);
                    if (!Number.isFinite(value) || (radix < 2 && value >= 60))
                        return fail(Outcome.INVALID_TIME_STRING);
                    seconds += value * 60 ** radix;
                    previousEnd = null;
                }
                if (++radix === 3) return fail(Outcome.INVALID_TIME_STRING);
            } else if (previousEnd !== null && current < previousEnd && !/[0-9.]/.test(c)) {
                return fail(Outcome.INVALID_TIME_STRING);
            }
            if (current === 0) {
                if (previousEnd !== null) {
                    const value = decimal(0, previousEnd + 1);
                    if (!Number.isFinite(value)) return fail(Outcome.INVALID_TIME_STRING);
                    seconds += value * 60 ** radix;
                }
                break;
            }
            previousEnd ??= current - 1;
        }
        return RationalTime.from_seconds(seconds, rate);
    }
    to_timecode(status?: ErrorStatus): string;
    to_timecode(rate: number, mode?: IsDropFrameRate, status?: ErrorStatus): string;
    to_timecode(
        rateOrStatus: number | ErrorStatus = this._rate,
        mode = IsDropFrameRate.InferFromRate,
        status?: ErrorStatus,
    ) {
        const target = typeof rateOrStatus === "number" ? rateOrStatus : this._rate;
        if (typeof rateOrStatus !== "number") status = rateOrStatus;
        if (status) Object.assign(status, new ErrorStatus());
        const fail = (outcome: Outcome) => {
            invalid(status, outcome);
            return "";
        };
        const frames = this.value_rescaled_to(target);
        if (frames < 0) return fail(Outcome.NEGATIVE_VALUE);
        let rate = RationalTime.nearest_smpte_timecode_rate(target);
        if (Math.abs(rate - target) > 0.1) return fail(Outcome.INVALID_TIMECODE_RATE);
        const drop = mode === IsDropFrameRate.ForceNo ? 0 : droppedFrames(rate);
        if (mode === IsDropFrameRate.ForceYes && !drop)
            return fail(Outcome.INVALID_RATE_FOR_DROP_FRAME_TIMECODE);
        if (!drop && Math.round(rate) === 24) rate = 24;
        let value = frames % (24 * Math.round(rate * 3600));
        const fps = Math.ceil(rate);
        if (drop) {
            const tenMinutes = Math.round(rate * 600);
            const remainder = Math.trunc(value % tenMinutes);
            value += drop * 9 * Math.floor(value / tenMinutes);
            if (remainder > drop)
                value += drop * Math.floor((remainder - drop) / (Math.round(rate) * 60 - drop));
        }
        const seconds = Math.floor(value / fps);
        return (
            [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(":") +
            (drop ? ";" : ":") +
            pad(Math.trunc(value % fps))
        );
    }
    to_nearest_timecode(status?: ErrorStatus): string;
    to_nearest_timecode(rate: number, mode?: IsDropFrameRate, status?: ErrorStatus): string;
    to_nearest_timecode(
        rateOrStatus: number | ErrorStatus = this._rate,
        mode = IsDropFrameRate.InferFromRate,
        status?: ErrorStatus,
    ) {
        const rate = typeof rateOrStatus === "number" ? rateOrStatus : this._rate;
        if (typeof rateOrStatus !== "number") status = rateOrStatus;
        return this.to_timecode(status ? RationalTime.nearest_smpte_timecode_rate(rate) : rate, mode, status);
    }
    to_time_string() {
        const seconds = this.to_seconds(),
            day = Math.abs(seconds) % 86400;
        const fraction = (day % 60) - Math.floor(day % 60);
        const rounded = Number(fraction.toPrecision(7));
        let digits = rounded.toString();
        if (rounded > 0 && rounded < 1e-4) digits = rounded.toExponential().replace(/e-(\d)$/, "e-0$1");
        return (
            (seconds < 0 || Object.is(seconds, -0) ? "-" : "") +
            [Math.floor(day / 3600), Math.floor(day / 60) % 60, Math.floor(day % 60)].map(pad).join(":") +
            (digits.slice(1, 8) || ".0")
        );
    }
}

export const DEFAULT_EPSILON_s = 1 / (2 * 192000);
export class TimeRange {
    private readonly start: RationalTime;
    private readonly length: RationalTime;
    constructor(start?: RationalTime, duration?: RationalTime);
    constructor(start: number, duration: number, rate: number);
    constructor(
        start: RationalTime | number = new RationalTime(),
        duration?: RationalTime | number,
        rate = 1,
    ) {
        this.start = typeof start === "number" ? new RationalTime(start, rate) : start;
        this.length =
            duration instanceof RationalTime ? duration : new RationalTime(duration, this.start.rate());
    }
    start_time() {
        return this.start;
    }
    duration() {
        return this.length;
    }
    is_valid_range() {
        return this.start.is_valid_time() && this.length.is_valid_time() && this.length.value() >= 0;
    }
    is_invalid_range() {
        return !this.is_valid_range();
    }
    end_time_exclusive() {
        return this.length.add(this.start.rescaled_to(this.length));
    }
    end_time_inclusive() {
        const end = this.end_time_exclusive();
        if (end.subtract(this.start.rescaled_to(this.length)).value() <= 1) return this.start;
        return Number.isInteger(this.length.value())
            ? end.subtract(new RationalTime(1, this.length.rate()))
            : end.floor();
    }
    static range_from_start_end_time(start: RationalTime, end: RationalTime) {
        return new TimeRange(start, RationalTime.duration_from_start_end_time(start, end));
    }
    static range_from_start_end_time_inclusive(start: RationalTime, end: RationalTime) {
        return new TimeRange(start, RationalTime.duration_from_start_end_time_inclusive(start, end));
    }
    duration_extended_by(other: RationalTime) {
        return new TimeRange(this.start, this.length.add(other));
    }
    extended_by(other: TimeRange) {
        const end = this.end_time_exclusive(),
            otherEnd = other.end_time_exclusive();
        return TimeRange.range_from_start_end_time(
            other.start.lt(this.start) ? other.start : this.start,
            end.lt(otherEnd) ? otherEnd : end,
        );
    }
    clamped(other: RationalTime): RationalTime;
    clamped(other: TimeRange): TimeRange;
    clamped(other: RationalTime | TimeRange) {
        if (other instanceof RationalTime) {
            const t = other.lt(this.start) ? this.start : other,
                end = this.end_time_inclusive();
            return end.lt(t) ? end : t;
        }
        const start = other.start.lt(this.start) ? this.start : other.start;
        const end = new TimeRange(start, other.length).end_time_exclusive(),
            max = this.end_time_exclusive();
        return new TimeRange(start, (max.lt(end) ? max : end).subtract(start));
    }
    private get begin() {
        return this.start.to_seconds();
    }
    private get end() {
        return this.end_time_exclusive().to_seconds();
    }
    contains(other: RationalTime | TimeRange, epsilon = DEFAULT_EPSILON_s) {
        return other instanceof RationalTime
            ? this.start.lte(other) && other.lt(this.end_time_exclusive())
            : other.begin - this.begin >= epsilon && this.end - other.end >= epsilon;
    }
    overlaps(other: RationalTime | TimeRange, epsilon = DEFAULT_EPSILON_s) {
        return other instanceof RationalTime
            ? this.contains(other)
            : other.begin - this.begin >= epsilon &&
                  this.end - other.begin >= epsilon &&
                  other.end - this.end >= epsilon;
    }
    before(other: RationalTime | TimeRange, epsilon = DEFAULT_EPSILON_s) {
        return (other instanceof RationalTime ? other.to_seconds() : other.begin) - this.end >= epsilon;
    }
    meets(other: TimeRange, epsilon = DEFAULT_EPSILON_s) {
        const delta = other.begin - this.end;
        return delta <= epsilon && delta >= 0;
    }
    begins(other: RationalTime | TimeRange, epsilon = DEFAULT_EPSILON_s) {
        return other instanceof RationalTime
            ? Math.abs(other.to_seconds() - this.begin) <= epsilon
            : Math.abs(other.begin - this.begin) <= epsilon && other.end - this.end >= epsilon;
    }
    finishes(other: RationalTime | TimeRange, epsilon = DEFAULT_EPSILON_s) {
        return other instanceof RationalTime
            ? Math.abs(other.to_seconds() - this.end) <= epsilon
            : Math.abs(other.end - this.end) <= epsilon && this.begin - other.begin >= epsilon;
    }
    intersects(other: TimeRange, epsilon = DEFAULT_EPSILON_s) {
        return other.end - this.begin >= epsilon && this.end - other.begin >= epsilon;
    }
    equals(other: TimeRange) {
        return (
            Math.abs(this.start.subtract(other.start).to_seconds()) < DEFAULT_EPSILON_s &&
            Math.abs(this.length.subtract(other.length).to_seconds()) < DEFAULT_EPSILON_s
        );
    }
}

export class TimeTransform {
    constructor(
        private readonly _offset = new RationalTime(),
        private readonly _scale = 1,
        private readonly _rate = -1,
    ) {}
    offset() {
        return this._offset;
    }
    scale() {
        return this._scale;
    }
    rate() {
        return this._rate;
    }
    applied_to(other: RationalTime): RationalTime;
    applied_to(other: TimeRange): TimeRange;
    applied_to(other: TimeTransform): TimeTransform;
    applied_to(other: RationalTime | TimeRange | TimeTransform): RationalTime | TimeRange | TimeTransform {
        if (other instanceof TimeRange)
            return TimeRange.range_from_start_end_time(
                this.applied_to(other.start_time()),
                this.applied_to(other.end_time_exclusive()),
            );
        const rate = this._rate > 0 ? this._rate : other.rate();
        if (other instanceof TimeTransform)
            return new TimeTransform(this._offset.add(other._offset), this._scale * other._scale, rate);
        const result = new RationalTime(other.value() * this._scale, other.rate()).add(this._offset);
        return rate > 0 ? result.rescaled_to(rate) : result;
    }
    equals(other: TimeTransform) {
        return (
            this._offset.equals(other._offset) && this._scale === other._scale && this._rate === other._rate
        );
    }
}
