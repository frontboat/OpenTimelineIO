/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Ported the OpenTimelineIO C++ error outcomes and diagnostics to TypeScript for timeline-ts.
 */

export enum Outcome {
    OK = 0,
    NOT_IMPLEMENTED,
    UNRESOLVED_OBJECT_REFERENCE,
    DUPLICATE_OBJECT_REFERENCE,
    MALFORMED_SCHEMA,
    JSON_PARSE_ERROR,
    CHILD_ALREADY_PARENTED,
    FILE_OPEN_FAILED,
    FILE_WRITE_FAILED,
    SCHEMA_ALREADY_REGISTERED,
    SCHEMA_NOT_REGISTERED,
    SCHEMA_VERSION_UNSUPPORTED,
    KEY_NOT_FOUND,
    ILLEGAL_INDEX,
    TYPE_MISMATCH,
    INTERNAL_ERROR,
    NOT_AN_ITEM,
    NOT_A_CHILD_OF,
    NOT_A_CHILD,
    NOT_DESCENDED_FROM,
    CANNOT_COMPUTE_AVAILABLE_RANGE,
    INVALID_TIME_RANGE,
    OBJECT_WITHOUT_DURATION,
    CANNOT_TRIM_TRANSITION,
    OBJECT_CYCLE,
    CANNOT_COMPUTE_BOUNDS,
    MEDIA_REFERENCES_DO_NOT_CONTAIN_ACTIVE_KEY,
    MEDIA_REFERENCES_CONTAIN_EMPTY_KEY,
    NOT_A_GAP,
}

const unknownOutcome = "unknown/illegal ErrorStatus::Outcome code";
const messages: Record<Outcome, string> = {
    [Outcome.OK]: "",
    [Outcome.NOT_IMPLEMENTED]: "method not implemented for this class",
    [Outcome.UNRESOLVED_OBJECT_REFERENCE]: "unresolved object reference encountered",
    [Outcome.DUPLICATE_OBJECT_REFERENCE]: "duplicate object reference encountered",
    [Outcome.MALFORMED_SCHEMA]: "schema specifier is malformed/illegal",
    [Outcome.JSON_PARSE_ERROR]: "JSON parse error",
    [Outcome.CHILD_ALREADY_PARENTED]: "child already has a parent",
    [Outcome.FILE_OPEN_FAILED]: "failed to open file for reading",
    [Outcome.FILE_WRITE_FAILED]: "failed to open file for writing",
    [Outcome.SCHEMA_ALREADY_REGISTERED]: "schema has already been registered",
    [Outcome.SCHEMA_NOT_REGISTERED]: "schema is not registered/known",
    [Outcome.KEY_NOT_FOUND]: "key not present reading from dictionary",
    [Outcome.ILLEGAL_INDEX]: "illegal index",
    [Outcome.TYPE_MISMATCH]: "type mismatch while decoding",
    [Outcome.INTERNAL_ERROR]: 'internal error (aka "this code has a bug")',
    [Outcome.NOT_DESCENDED_FROM]: "item is not a descendent of specified object",
    [Outcome.NOT_A_CHILD_OF]: "item is not a child of specified object",
    [Outcome.NOT_AN_ITEM]: "object is not descendent of Item type",
    [Outcome.SCHEMA_VERSION_UNSUPPORTED]: "unsupported schema version",
    [Outcome.NOT_A_CHILD]: "item has no parent",
    [Outcome.CANNOT_COMPUTE_AVAILABLE_RANGE]: "Cannot compute available range",
    [Outcome.INVALID_TIME_RANGE]: "computed time range would be invalid",
    [Outcome.OBJECT_WITHOUT_DURATION]: "cannot compute duration on this type of object",
    [Outcome.CANNOT_TRIM_TRANSITION]: "cannot trim transition",
    [Outcome.OBJECT_CYCLE]: unknownOutcome, // The C++ formatter uses its fallback message for cycles.
    [Outcome.CANNOT_COMPUTE_BOUNDS]: "cannot compute image bounds",
    [Outcome.MEDIA_REFERENCES_DO_NOT_CONTAIN_ACTIVE_KEY]: "active key not found in media references",
    [Outcome.MEDIA_REFERENCES_CONTAIN_EMPTY_KEY]: "the media references cannot contain an empty key",
    [Outcome.NOT_A_GAP]: "object is not descendent of Gap type",
};

export class ErrorStatus {
    static readonly Outcome = Outcome;
    static outcome_to_string(code: Outcome) {
        return messages[code] ?? unknownOutcome;
    }
    details: string;
    full_description: string;
    constructor(
        public outcome = Outcome.OK,
        details?: string,
        public object_details: unknown = null,
    ) {
        const description = ErrorStatus.outcome_to_string(outcome);
        this.details = details ?? description;
        this.full_description = details === undefined ? description : description + ": " + details;
    }
}
export function is_error(status?: ErrorStatus | null) {
    return status != null && status.outcome !== Outcome.OK;
}
export function report(
    status: ErrorStatus | undefined,
    outcome: Outcome,
    details?: string,
    object?: unknown,
) {
    if (status) Object.assign(status, new ErrorStatus(outcome, details, object));
    return false;
}
