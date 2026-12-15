/**
 * Builds the MCP server for one request (stateless). Uses the SDK's low-level `Server` instead of
 * `McpServer` because `McpServer` validates tool input itself and answers with its own text error;
 * Caldo must answer invalid input with the spec error JSON `{ code, message, missing? }`.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
  McpError,
  type CallToolResult,
  type GetPromptResult,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { DaySchema, parseInput } from "@/contracts";
import { isCaldoError, type CaldoErrorBody } from "@/domain/errors";
import type { Ctx } from "@/services/context";
import { CHECKIN_PROMPT, checkoutPrompt, SERVER_INSTRUCTIONS } from "./instructions";
import { TOOLS, TOOLS_BY_NAME } from "./tools";

export const SERVER_INFO = { name: "caldo", version: "0.1.0" } as const;

const INTERNAL_ERROR_MESSAGE = "Internal server error. Try again in a moment.";

function jsonSchema(schema: z.ZodType, io: "input" | "output") {
  // draft-7 matches what the SDK's McpServer emits, so every SDK client validates it.
  const json: Record<string, unknown> = z.toJSONSchema(schema, { target: "draft-7", io });
  delete json.$schema;
  return json as { type: "object"; [key: string]: unknown };
}

/** A tool error result whose text is exactly the spec error JSON. */
export function toolError(body: CaldoErrorBody): CallToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify(body) }] };
}

const PROMPTS = [
  {
    name: "checkin",
    title: "Check-in",
    description: "Start the day: run check_in and walk through the lists.",
    arguments: [],
  },
  {
    name: "checkout",
    title: "Check-out",
    description: "End the day: run check_out, ask what is missing and propose the missing writes.",
    arguments: [
      {
        name: "day",
        description: "Day to close (YYYY-MM-DD), today by default.",
        required: false,
      },
    ],
  },
] as const;

function promptResult(description: string, text: string): GetPromptResult {
  return { description, messages: [{ role: "user", content: { type: "text", text } }] };
}

export function createMcpServer(ctx: Ctx): Server {
  const server = new Server(SERVER_INFO, {
    capabilities: { tools: {}, prompts: {} },
    instructions: SERVER_INSTRUCTIONS,
  });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: jsonSchema(t.input, "input"),
      outputSchema: jsonSchema(t.output, "output"),
      annotations: t.annotations,
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
    const def = TOOLS_BY_NAME.get(request.params.name);
    if (!def) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${request.params.name}`);
    }
    try {
      const input = parseInput(def.input, request.params.arguments ?? {});
      const output = await def.run(ctx, input);
      return {
        structuredContent: output as Record<string, unknown>,
        content: [{ type: "text", text: def.summarize(output) }],
      };
    } catch (error) {
      if (isCaldoError(error)) return toolError(error.toJSON());
      console.error(
        JSON.stringify({
          level: "error",
          msg: "mcp tool failed",
          tool: def.name,
          userId: ctx.actor.userId,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return { isError: true, content: [{ type: "text", text: INTERNAL_ERROR_MESSAGE }] };
    }
  });

  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: PROMPTS.map((p) => ({ ...p, arguments: [...p.arguments] })),
  }));

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    if (name === "checkin") return promptResult(PROMPTS[0].description, CHECKIN_PROMPT);
    if (name === "checkout") {
      const day = args?.day || undefined;
      if (day !== undefined && !DaySchema.safeParse(day).success) {
        throw new McpError(ErrorCode.InvalidParams, "day must be YYYY-MM-DD");
      }
      return promptResult(PROMPTS[1].description, checkoutPrompt(day));
    }
    throw new McpError(ErrorCode.InvalidParams, `Unknown prompt: ${name}`);
  });

  return server;
}
