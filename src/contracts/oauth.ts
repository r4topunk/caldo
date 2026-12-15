/**
 * MCP OAuth (app v3, A4): Caldo is the OAuth 2.1 authorization server for its own /mcp resource.
 * Wire shapes follow the RFCs (6749/OAuth 2.1, 7591, 7009, 8707, 9728 and the Client ID Metadata
 * Document draft); the connection shapes are what the Agentes screen shows.
 */
import { z } from "zod";
import { TimestampSchema } from "./common";

/** Opaque credential prefixes; the rest is 32 random bytes (base64url). */
export const OAUTH_ACCESS_PREFIX = "caldo_oat_";
export const OAUTH_REFRESH_PREFIX = "caldo_ort_";
export const OAUTH_CODE_PREFIX = "caldo_oac_";
/** client_id handed out by dynamic client registration. */
export const OAUTH_DCR_CLIENT_PREFIX = "caldo_dcr_";

const optional = z.string().optional();

/** GET /oauth/authorize query, and the consent form (same fields plus the decision). */
export const AuthorizeParams = z.object({
  response_type: optional,
  client_id: optional,
  redirect_uri: optional,
  code_challenge: optional,
  code_challenge_method: optional,
  /** Opaque to the server: returned untouched. */
  state: optional,
  scope: optional,
  resource: optional,
});
export type AuthorizeParams = z.infer<typeof AuthorizeParams>;

export const ConsentDecision = z.enum(["approve", "deny"]);
export type ConsentDecision = z.infer<typeof ConsentDecision>;

/** POST /oauth/token (application/x-www-form-urlencoded). Checked field by field by the service. */
export const TokenRequest = z.object({
  grant_type: optional,
  code: optional,
  redirect_uri: optional,
  code_verifier: optional,
  client_id: optional,
  refresh_token: optional,
  resource: optional,
});
export type TokenRequest = z.infer<typeof TokenRequest>;

export const TokenResponse = z.object({
  access_token: z.string(),
  token_type: z.literal("Bearer"),
  expires_in: z.number().int().positive(),
  refresh_token: z.string(),
});
export type TokenResponse = z.infer<typeof TokenResponse>;

/** POST /oauth/revoke (RFC 7009). */
export const RevokeRequest = z.object({
  token: optional,
  token_type_hint: optional,
  client_id: optional,
});
export type RevokeRequest = z.infer<typeof RevokeRequest>;

const RedirectUris = z.array(z.string().min(1).max(2000)).min(1).max(10);

/** POST /oauth/register body (RFC 7591). Unknown fields are ignored. */
export const ClientRegistrationRequest = z.object({
  redirect_uris: RedirectUris,
  client_name: z.string().trim().max(200).optional(),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
});
export type ClientRegistrationRequest = z.infer<typeof ClientRegistrationRequest>;

export const ClientRegistrationResponse = z.object({
  client_id: z.string(),
  client_id_issued_at: z.number().int(),
  client_name: z.string(),
  redirect_uris: z.array(z.string()),
  grant_types: z.array(z.string()),
  response_types: z.array(z.string()),
  token_endpoint_auth_method: z.literal("none"),
});
export type ClientRegistrationResponse = z.infer<typeof ClientRegistrationResponse>;

/** Client ID Metadata Document, fetched from the https URL used as client_id. */
export const ClientIdMetadataDocument = z.object({
  client_id: z.string(),
  client_name: z.string().trim().min(1).max(200),
  redirect_uris: RedirectUris,
  token_endpoint_auth_method: z.string().optional(),
  client_secret: z.string().optional(),
});
export type ClientIdMetadataDocument = z.infer<typeof ClientIdMetadataDocument>;

// ---------------------------------------------------------------- connections (Agentes screen)

export const ConnectionSchema = z.object({
  id: z.uuid(),
  client_name: z.string().describe("Name the client registered with (e.g. ChatGPT)."),
  client_label: z.string().describe("Client recorded on events (e.g. chatgpt)."),
  nickname: z
    .string()
    .nullable()
    .describe("Name the person gave the connection (e.g. Claude pessoal); null on old connections."),
  connected_at: TimestampSchema,
  last_used_at: TimestampSchema.nullable(),
});
export type ConnectionOutput = z.infer<typeof ConnectionSchema>;

export const ListConnectionsOutput = z.object({ connections: z.array(ConnectionSchema) });
export type ListConnectionsOutput = z.infer<typeof ListConnectionsOutput>;

export const DisconnectInput = z.object({ id: z.uuid() });
export type DisconnectInput = z.infer<typeof DisconnectInput>;

export const CONNECTION_NICKNAME_MAX = 60;

export const RenameConnectionInput = z.object({
  id: z.uuid(),
  nickname: z.string().trim().min(1).max(CONNECTION_NICKNAME_MAX),
});
export type RenameConnectionInput = z.infer<typeof RenameConnectionInput>;

/** The person's most recently used agent credential (OAuth connection or personal token). */
export const AgentUseSchema = z.object({
  client_label: z.string().nullable(),
  last_used_at: TimestampSchema,
});
export type AgentUse = z.infer<typeof AgentUseSchema>;
