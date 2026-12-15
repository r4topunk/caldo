/**
 * REST error mapping. Every error leaves as the same `{ code, message, missing? }` body the MCP
 * tools return; only the HTTP status is REST-specific.
 */
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";
import { parseInput } from "@/contracts";
import { CaldoError, invalidValue, isCaldoError, type ErrorCode } from "@/domain/errors";

/** HTTP status per error code for /api/v1. Validation errors are 400. */
export const REST_ERROR_STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  missing_fields: 400,
  invalid_value: 400,
  forbidden: 403,
  not_found: 404,
  undo_expired: 409,
};

export function errorResponse(c: Context, error: CaldoError) {
  return c.json(error.toJSON(), REST_ERROR_STATUS[error.code]);
}

/** Hono `onError` for the REST app: domain errors keep their shape, anything else is a 500. */
export function onApiError(error: Error, c: Context) {
  if (isCaldoError(error)) return errorResponse(c, error);
  console.error(JSON.stringify({ level: "error", scope: "api", path: c.req.path, message: error.message }));
  return c.json({ code: "internal_error", message: "Internal server error." }, 500);
}

/** Request JSON body, `{}` when empty. Malformed JSON is `invalid_value`. */
export async function readJson(c: Context): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (text.trim() === "") return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalidValue("Invalid JSON body.");
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw invalidValue("The request body must be a JSON object.");
  }
  return value as Record<string, unknown>;
}

/** Parses input with a shared contract, throwing the domain error on failure. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  return parseInput(schema, input);
}
