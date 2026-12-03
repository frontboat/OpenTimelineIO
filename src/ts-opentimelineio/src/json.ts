/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Adapted the numeric and JSON encoding behavior of the OpenTimelineIO C++ reader and writer for timeline-ts.
 */

// RapidJSON accepts non-finite numbers and 64-bit integers. Keep quoted strings intact when replacing numeric tokens for JSON.parse.
const stringToken = /"(?:[^"\\\x00-\x1f]|\\.)*"(\s*:)?/g;
const tokens =
    /"(?:[^"\\\x00-\x1f]|\\.)*"(\s*:)?|-?(?:Infinity|Inf|NaN|(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
// Match RapidJSON at normal precision. Accumulate integer digits in 64 bits, then scale the significand as a double.
function rapidNumber(token: string): number | bigint | WireDouble {
    if (/[.eE]/.test(token) && Number.isSafeInteger(Number(token))) return new WireDouble(Number(token));
    const negative = token.startsWith("-");
    const [mantissa = "", exponent = "0"] = token.replace(/^-/, "").split(/[eE]/);
    const [whole = "", fraction = ""] = mantissa.split(".");
    const limit = negative ? 1n << 63n : (1n << 64n) - 1n;
    let integer = 0n,
        index = 0;
    for (; index < whole.length; ++index) {
        const next = integer * 10n + BigInt(whole.charAt(index));
        if (next > limit) break;
        integer = next;
    }
    const large = index < whole.length;
    if (!large && !/[.eE]/.test(token)) {
        const signed = negative ? -integer : integer & 0x7fffffffffffffffn;
        return Number.isSafeInteger(Number(signed)) ? Number(signed) : signed;
    }
    let significand = Number(integer),
        digits = index - 1;
    for (; index < whole.length; ++index) significand = significand * 10 + Number(whole.charAt(index));
    let places = 0;
    if (!large) {
        while (places < fraction.length && integer <= 9007199254740991n) {
            integer = integer * 10n + BigInt(fraction.charAt(places++));
            if (integer) digits++;
        }
        significand = Number(integer);
    }
    while (places < fraction.length && digits < 17) {
        significand = significand * 10 + Number(fraction.charAt(places++));
        if (significand) digits++;
    }
    let power = Number(exponent) - places;
    if (power < -308) {
        significand /= 1e308;
        power += 308;
    }
    const factor = Number("1e" + Math.abs(power));
    const value = power < 0 ? significand / factor : significand * factor;
    if (!Number.isFinite(value)) throw new SyntaxError("Number too large");
    return new WireDouble(negative ? -value : value);
}
// The C++ reader treats 1 as an integer and 1.0 as a double.
export class WireDouble {
    constructor(readonly value: number) {}
}
export function parse(input: string, nativeDecimals = false): unknown {
    const json = input.replace(tokens, (token, key) => {
        if (key) return token;
        if (token.startsWith('"')) return '"s' + token.slice(1);
        if (token.endsWith("Inf") || token.endsWith("Infinity"))
            return token.startsWith("-") ? '"-Infinity"' : '"Infinity"';
        if (token.endsWith("NaN")) return '"NaN"';
        if (
            (nativeDecimals && /[.eE]/.test(token)) ||
            (/^-?\d+$/.test(token) && !Number.isSafeInteger(Number(token)))
        )
            return '"' + token + '"';
        return token;
    });
    return JSON.parse(json, (_, v: unknown) => {
        if (typeof v !== "string") return v;
        if (v.startsWith("s")) return v.slice(1);
        if (nativeDecimals && /^-?\d/.test(v)) return rapidNumber(v);
        if (/^-?\d+$/.test(v)) {
            const integer = BigInt(v);
            if (integer >= -(1n << 63n) && integer < 1n << 64n) return integer;
        }
        return Number(v);
    });
}
// RapidJSON writes a fractional part for double fields, even for whole numbers.
const doubleFields: Record<string, readonly string[]> = {
    "RationalTime.1": ["rate", "value"],
    "TimeTransform.1": ["rate", "scale"],
    "V2d.1": ["x", "y"],
    "Color.1": ["r", "g", "b", "a"],
    "LinearTimeWarp.1": ["time_scalar"],
    "FreezeFrame.1": ["time_scalar"],
    "ImageSequenceReference.1": ["rate"],
};
export function stringify(value: unknown, indent: number) {
    const json = JSON.stringify(
        value,
        function (this: Record<string, unknown>, key: string, v: unknown) {
            if (typeof v === "string") return "s" + v;
            if (typeof v === "bigint" || (typeof v === "number" && !Number.isFinite(v))) return String(v);
            if (
                typeof v === "number" &&
                Number.isInteger(v) &&
                Math.abs(v) < 1e21 &&
                typeof this.OTIO_SCHEMA === "string" &&
                Object.hasOwn(doubleFields, this.OTIO_SCHEMA) &&
                doubleFields[this.OTIO_SCHEMA]?.includes(key)
            ) {
                return (Object.is(v, -0) ? "-0" : String(v)) + ".0";
            }
            return v;
        },
        indent,
    );
    return json.replace(stringToken, (token, key) =>
        key ? token : token.startsWith('"s') ? '"' + token.slice(2) : token.slice(1, -1),
    );
}
