/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 */

export type SchemaDescriptor = Readonly<{ name: string; version: number }>;

export function defineSchema(type: object, name: string, version: number) {
    Object.defineProperty(type, "Schema", {
        value: Object.freeze({ name, version }),
        enumerable: true,
    });
}
