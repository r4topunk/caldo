/**
 * Maps a Zod validation failure to the domain error, so REST and MCP answer invalid input with
 * the same `{ code, message, missing? }` shape as service errors.
 */
import type { z } from "zod";
import { CaldoError } from "@/domain/errors";

function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  let value: unknown = input;
  for (const key of path) {
    if (value === null || typeof value !== "object") return undefined;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  return value;
}

/** Missing required fields become `missing_fields` (all at once); anything else `invalid_value`. */
export function zodToCaldoError(error: z.ZodError, input: unknown): CaldoError {
  const missing: string[] = [];
  const invalid: string[] = [];
  for (const issue of error.issues) {
    const name = issue.path.map(String).join(".") || "input";
    // Absent is missing whatever the check (a missing enum fails as invalid_value, not invalid_type).
    if (valueAt(input, issue.path) === undefined) {
      if (!missing.includes(name)) missing.push(name);
    } else if (!invalid.includes(name)) {
      invalid.push(name);
    }
  }
  if (missing.length > 0) {
    return new CaldoError("missing_fields", `Missing: ${missing.join(", ")}`, missing);
  }
  return new CaldoError("invalid_value", `Invalid value in: ${invalid.join(", ")}`);
}

/** Parses `input` with `schema` or throws the domain error. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw zodToCaldoError(result.error, input);
  return result.data;
}
