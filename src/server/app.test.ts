import { describe, expect, it } from "vitest";
import { app } from "./app";

describe("health route", () => {
  it("GET /api/v1/health returns ok", async () => {
    const res = await app.request("/api/v1/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, service: "caldo" });
  });

  it("mounts /mcp without env vars and refuses requests with no token", async () => {
    const res = await app.request("/mcp", { method: "POST" });
    expect(res.status).toBe(401);
  });
});
