import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { OpenCode } from "@opencode/client";
import { existsSync } from "node:fs";
import { ArmAgent } from "../../agent/arm-agent";
import * as pricing from "../../lib/openrouter-pricing";
import type { AgentCommand, CommandResponse, OpenCodeProvidersResponse } from "../../nats/types";
import * as startup from "../opencode-v2-server";
import { ModelCheckError } from "../model-check-error";
import { verifySpawnModel } from "../model-preflight";

const restore: Array<() => void> = [];
afterEach(() => { for (const fn of restore.splice(0)) fn(); });

function mockProbe(error?: string, text = "OK", warming = false) {
  let closed = false;
  let directory = "";
  let created: Record<string, unknown> = {};
  const paths: string[] = [];
  let catalogReads = 0;
  const transport: typeof fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    paths.push(`${request.method} ${path}`);
    if (path.endsWith("/wait") || request.method === "DELETE") return new Response(null, { status: 204 });
    if (path === "/api/plugin") return Response.json({ data: [{ id: "provider" }] });
    if (path === "/api/model") {
      catalogReads++;
      return Response.json({ data: [
        { providerID: "opencode", id: "working-model", enabled: !warming || catalogReads > 1 },
        { providerID: "opencode", id: "disabled-model", enabled: false },
      ] });
    }
    if (path === "/api/session" && request.method === "POST") {
      created = await request.json() as Record<string, unknown>;
      return Response.json({ data: { id: "probe" } });
    }
    if (path === "/api/session/probe/message") return Response.json({ data: [{ id: "message", type: "assistant", time: { created: 1, completed: 2 },
      content: [{ type: "text", text }], ...(error ? { error: { type: "api", message: error } } : {}) }], cursor: {} });
    return Response.json({ data: {} });
  }, { preconnect: fetch.preconnect });
  const mock = spyOn(startup, "startModelCheckServer").mockImplementation(async path => {
    directory = path;
    return { client: OpenCode.make({ baseUrl: "http://opencode.test", fetch: transport }), close: async () => { closed = true; } };
  });
  restore.push(() => mock.mockRestore());
  return { inspect: () => ({ closed, directory, created, paths, catalogReads }) };
}

describe("native V2 model preflight", () => {
  it("checks generation and cleans only its temporary session and directory", async () => {
    const probe = mockProbe();
    await verifySpawnModel("opencode-api", "opencode", "working-model");
    const state = probe.inspect();
    expect(state.created).toMatchObject({ agent: "build", model: { providerID: "opencode", id: "working-model" },
      permissions: [{ action: "*", resource: "*", effect: "deny" }] });
    expect(state.paths).toContain("POST /api/session/probe/prompt");
    expect(state.paths).toContain("POST /api/session/probe/interrupt");
    expect(state.paths).toContain("DELETE /api/session/probe");
    expect(state.closed).toBe(true);
    expect(existsSync(state.directory)).toBe(false);
  });
  it("waits for a cold provider and uses the arm workspace for the check", async () => {
    const probe = mockProbe(undefined, "OK", true);
    await verifySpawnModel("opencode-api", "opencode", "working-model", process.cwd());
    expect(probe.inspect().catalogReads).toBe(2);
    expect(probe.inspect().created.location).toEqual({ directory: process.cwd() });
  });
  it("lists enabled models on the selected host without a generation request", async () => {
    const probe = mockProbe();
    const prices = spyOn(pricing, "getOpenRouterPricingCatalog").mockResolvedValue(null);
    restore.push(() => prices.mockRestore());
    const host = new ArmAgent({ natsUrl: "nats://localhost:4222", coleoDir: "/tmp", workspaceRoot: process.cwd() });
    const { data } = await (host as unknown as {
      handleCommand(command: AgentCommand): Promise<CommandResponse<OpenCodeProvidersResponse>>;
    }).handleCommand({ type: "get_opencode_providers", requestId: "pick" });
    expect(data?.providers[0]?.models.map(model => model.id)).toEqual(["working-model"]);
    expect(probe.inspect().created).toEqual({});
    expect(probe.inspect().directory).toBe(process.cwd());
    expect(probe.inspect().closed).toBe(true);
  });
  it("rejects a model absent from the native catalog before creating a session", async () => {
    const probe = mockProbe();
    await expect(verifySpawnModel("opencode-api", "opencode", "missing-model")).rejects.toThrow("not enabled");
    expect(probe.inspect().created).toEqual({});
    expect(probe.inspect().closed).toBe(true);
  }, 10_000);
  it("surfaces expired provider keys from successful HTTP message responses", async () => {
    const probe = mockProbe("This API key has expired");
    await expect(verifySpawnModel("opencode-api", "opencode", "working-model")).rejects.toThrow("This API key has expired");
    expect(probe.inspect().closed).toBe(true);
  });
  it("does not accept an empty response as proof of model access", async () => {
    mockProbe(undefined, "");
    await expect(verifySpawnModel("opencode-api", "opencode", "working-model")).rejects.toThrow("did not return a text response");
  });
  it("does not mislabel a startup failure as a provider-login problem", async () => {
    const mock = spyOn(startup, "startModelCheckServer").mockRejectedValue(new Error("OpenCode V2 could not start"));
    restore.push(() => mock.mockRestore());
    try { await verifySpawnModel("opencode-api", "opencode", "working-model"); throw new Error("Expected failure"); }
    catch (error) { expect(error).not.toBeInstanceOf(ModelCheckError); expect(String(error)).toContain("could not start"); }
  });
});
