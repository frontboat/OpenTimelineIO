/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Adapted the schema version table in src/opentimelineio/CORE_VERSION_MAP.cpp for timeline-ts.
 */

import type { SchemaVersionMap } from "./schema.js";

const v0_14_0 = Object.freeze({
    Adapter: 1,
    Clip: 1,
    Composable: 1,
    Composition: 1,
    Effect: 1,
    ExternalReference: 1,
    FreezeFrame: 1,
    Gap: 1,
    GeneratorReference: 1,
    HookScript: 1,
    ImageSequenceReference: 1,
    Item: 1,
    LinearTimeWarp: 1,
    Marker: 2,
    MediaLinker: 1,
    MediaReference: 1,
    MissingReference: 1,
    PluginManifest: 1,
    SchemaDef: 1,
    SerializableCollection: 1,
    SerializableObject: 1,
    SerializableObjectWithMetadata: 1,
    Stack: 1,
    TimeEffect: 1,
    Timeline: 1,
    Track: 1,
    Transition: 1,
    UnknownSchema: 1,
} as const);
const v0_15_0 = Object.freeze({
    ...v0_14_0,
    Clip: 2,
    Test: 1,
} as const);
const v0_19_0_dev1 = Object.freeze({
    ...v0_15_0,
    Marker: 3,
} as const);
export const CORE_VERSION_MAP = Object.freeze({
    "0.14.0": v0_14_0,
    "0.15.0": v0_15_0,
    "0.16.0": v0_15_0,
    "0.17.0": v0_15_0,
    "0.18.0": v0_15_0,
    "0.18.1": v0_15_0,
    "0.19.0.dev1": v0_19_0_dev1,
} as const) satisfies Readonly<Record<string, Readonly<SchemaVersionMap>>>;

export type CoreRelease = keyof typeof CORE_VERSION_MAP;

export function isCoreRelease(release: string): release is CoreRelease {
    return Object.hasOwn(CORE_VERSION_MAP, release);
}
