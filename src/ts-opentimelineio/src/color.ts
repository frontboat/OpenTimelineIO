/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Adapted the OpenTimelineIO C++ color and geometry API for timeline-ts.
 */

export class Color {
    static readonly Schema = { name: "Color", version: 1 };
    private _r: number;
    constructor(copy: Color);
    constructor(r?: number, g?: number, b?: number, a?: number, name?: string);
    constructor(
        r: number | Color = 1,
        private _g = 1,
        private _b = 1,
        private _a = 1,
        private _name = "",
    ) {
        this._r = typeof r === "number" ? r : r._r;
        if (r instanceof Color) {
            this._g = r._g;
            this._b = r._b;
            this._a = r._a;
            this._name = r._name;
        }
    }
    r() {
        return this._r;
    }
    set_r(value: number) {
        this._r = value;
    }
    g() {
        return this._g;
    }
    set_g(value: number) {
        this._g = value;
    }
    b() {
        return this._b;
    }
    set_b(value: number) {
        this._b = value;
    }
    a() {
        return this._a;
    }
    set_a(value: number) {
        this._a = value;
    }
    name() {
        return this._name;
    }
    set_name(value: string) {
        this._name = value;
    }
    static get pink() {
        return new Color(1.0, 0.0, 1.0, 1.0, "Pink");
    }
    static get red() {
        return new Color(1.0, 0.0, 0.0, 1.0, "Red");
    }
    static get orange() {
        return new Color(1.0, 0.5, 0.0, 1.0, "Orange");
    }
    static get yellow() {
        return new Color(1.0, 1.0, 0.0, 1.0, "Yellow");
    }
    static get green() {
        return new Color(0.0, 1.0, 0.0, 1.0, "Green");
    }
    static get cyan() {
        return new Color(0.0, 1.0, 1.0, 1.0, "Cyan");
    }
    static get blue() {
        return new Color(0.0, 0.0, 1.0, 1.0, "Blue");
    }
    static get purple() {
        return new Color(0.5, 0.0, 0.5, 1.0, "Purple");
    }
    static get magenta() {
        return new Color(1.0, 0.0, 1.0, 1.0, "Magenta");
    }
    static get black() {
        return new Color(0.0, 0.0, 0.0, 1.0, "Black");
    }
    static get white() {
        return new Color(1.0, 1.0, 1.0, 1.0, "White");
    }
    static get transparent() {
        return new Color(0.0, 0.0, 0.0, 0.0, "Transparent");
    }

    static from_hex(input: string) {
        const hex = input.replace(/^(?:#|0x)/i, "");
        if (![3, 4, 6, 8].includes(hex.length) || /[^0-9a-f]/i.test(hex))
            throw new RangeError("Invalid hex format");
        const short = hex.length <= 4;
        const channels = hex.match(short ? /./g : /../g)!.map((s) => parseInt(s, 16));
        return Color.from_int_list(channels, short ? 4 : 8);
    }
    static from_float_list(values: readonly number[]) {
        if (values.length !== 3 && values.length !== 4)
            throw new RangeError("List must have exactly 3 or 4 elements");
        return new Color(...values);
    }
    static from_int_list(values: readonly number[], bit_depth: number) {
        return Color.from_float_list(values.map((v) => v / (2 ** bit_depth - 1)));
    }
    static from_abgr_int(value: number) {
        return Color.from_int_list(
            [0, 8, 16, 24].map((shift) => (value >>> shift) & 255),
            8,
        );
    }
    to_rgba_float_list(): [number, number, number, number] {
        return [this._r, this._g, this._b, this._a];
    }
    to_rgba_int_list(base: number): [number, number, number, number] {
        const scale = 2 ** base - 1;
        const channel = (v: number) => Math.trunc(v * scale);
        return [channel(this._r), channel(this._g), channel(this._b), channel(this._a)];
    }
    to_hex() {
        return (
            "#" +
            this.to_rgba_int_list(8)
                .map((v) => v.toString(16).padStart(2, "0"))
                .join("")
        );
    }
    to_abgr_int() {
        const [r, g, b, a] = this.to_rgba_int_list(8);
        return ((a << 24) + (b << 16) + (g << 8) + r) >>> 0;
    }
    equals(other: Color) {
        return this.to_hex() === other.to_hex() && this.to_abgr_int() === other.to_abgr_int();
    }
}
export class V2d {
    constructor(
        public x = 0,
        public y = 0,
    ) {}
}
export class Box2d {
    constructor(
        public min = new V2d(Number.MAX_VALUE, Number.MAX_VALUE),
        public max = new V2d(-Number.MAX_VALUE, -Number.MAX_VALUE),
    ) {}
    copy() {
        return new Box2d(new V2d(this.min.x, this.min.y), new V2d(this.max.x, this.max.y));
    }
    extendBy(box: Box2d) {
        this.min = new V2d(Math.min(this.min.x, box.min.x), Math.min(this.min.y, box.min.y));
        this.max = new V2d(Math.max(this.max.x, box.max.x), Math.max(this.max.y, box.max.y));
    }
}
