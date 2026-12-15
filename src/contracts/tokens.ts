/** Personal tokens (`GET|POST|DELETE /me/tokens`). The plaintext token is returned once, on create. */
import { z } from "zod";
import { TimestampSchema } from "./common";

export const TOKEN_PREFIX = "caldo_pat_";

export const ClientLabelSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, "Use lower case letters, digits, dot, dash or underscore")
  .describe("Agent client recorded on every event as client (e.g. claude-code).");

export const CreateTokenInput = z.object({
  name: z.string().trim().min(1).max(64).describe("Name to recognize the token later."),
  client_label: ClientLabelSchema.optional(),
});
export type CreateTokenInput = z.infer<typeof CreateTokenInput>;

export const TokenSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  prefix: z.string().describe("Visible, non-secret start of the token."),
  client_label: z.string().nullable(),
  created_at: TimestampSchema,
  last_used_at: TimestampSchema.nullable(),
  revoked_at: TimestampSchema.nullable(),
});
export type TokenOutput = z.infer<typeof TokenSchema>;

export const CreateTokenOutput = z.object({
  token: TokenSchema,
  secret: z
    .string()
    .startsWith(TOKEN_PREFIX)
    .describe("Plaintext token, shown once and never stored. Send as Authorization: Bearer."),
});
export type CreateTokenOutput = z.infer<typeof CreateTokenOutput>;

export const ListTokensOutput = z.object({ tokens: z.array(TokenSchema) });
export type ListTokensOutput = z.infer<typeof ListTokensOutput>;

export const RevokeTokenInput = z.object({ id: z.uuid() });
export type RevokeTokenInput = z.infer<typeof RevokeTokenInput>;
