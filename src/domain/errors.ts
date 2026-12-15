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
export type CaldoErrorBody = {
  code: ErrorCode;
  message: string;
  missing?: string[];
};

export class CaldoError extends Error {
  readonly code: ErrorCode;
  readonly missing?: string[];

  constructor(code: ErrorCode, message: string, missing?: string[]) {
    super(message);
    this.name = "CaldoError";
    this.code = code;
    if (missing !== undefined) this.missing = [...missing];
  }

  toJSON(): CaldoErrorBody {
    const body: CaldoErrorBody = { code: this.code, message: this.message };
    if (this.missing !== undefined) body.missing = [...this.missing];
    return body;
  }
}

export function isCaldoError(value: unknown): value is CaldoError {
  return value instanceof CaldoError;
}

// ---------------------------------------------------------------- constructors

/** `missing` lists every missing field (API names, e.g. `recheck_on`), all at once. */
export function missingFields(message: string, missing: string[]): CaldoError {
  return new CaldoError("missing_fields", message, missing);
}

export function forbidden(message = "You do not have permission for this action."): CaldoError {
  return new CaldoError("forbidden", message);
}

export function notFound(message = "Not found."): CaldoError {
  return new CaldoError("not_found", message);
}

export function invalidValue(message: string): CaldoError {
  return new CaldoError("invalid_value", message);
}

export function undoExpired(
  message = "It can no longer be undone: the 24-hour window has passed.",
): CaldoError {
  return new CaldoError("undo_expired", message);
}
