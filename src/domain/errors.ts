/**
 * The one error type thrown by services and serialized identically by REST and MCP.
 * Shape (spec "Status rules"): `{ code, message, missing? }`. Messages are in English.
 */

export const ERROR_CODES = [
  "missing_fields",
  "forbidden",
  "not_found",
  "invalid_value",
  "undo_expired",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Wire shape of every error, for both REST bodies and MCP tool errors. */
export type OcaErrorBody = {
  code: ErrorCode;
  message: string;
  missing?: string[];
};

export class OcaError extends Error {
  readonly code: ErrorCode;
  readonly missing?: string[];

  constructor(code: ErrorCode, message: string, missing?: string[]) {
    super(message);
    this.name = "OcaError";
    this.code = code;
    if (missing !== undefined) this.missing = [...missing];
  }

  toJSON(): OcaErrorBody {
    const body: OcaErrorBody = { code: this.code, message: this.message };
    if (this.missing !== undefined) body.missing = [...this.missing];
    return body;
  }
}

export function isOcaError(value: unknown): value is OcaError {
  return value instanceof OcaError;
}

// ---------------------------------------------------------------- constructors

/** `missing` lists every missing field (API names, e.g. `recheck_on`), all at once. */
export function missingFields(message: string, missing: string[]): OcaError {
  return new OcaError("missing_fields", message, missing);
}

export function forbidden(message = "You do not have permission for this action."): OcaError {
  return new OcaError("forbidden", message);
}

export function notFound(message = "Not found."): OcaError {
  return new OcaError("not_found", message);
}

export function invalidValue(message: string): OcaError {
  return new OcaError("invalid_value", message);
}

export function undoExpired(
  message = "It can no longer be undone: the 24-hour window has passed.",
): OcaError {
  return new OcaError("undo_expired", message);
}
