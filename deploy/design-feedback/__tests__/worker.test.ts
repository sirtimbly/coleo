import { afterAll, afterEach, expect, spyOn, test } from "bun:test";
import worker from "../worker";

const origin = "https://design.graphiteeducation.com";
const headers = { Origin: origin, "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.1" };
const data = { design: "forms/finance/payment/v2", name: "Test", comment: "<b>Change</b>", width: 1024, height: 768, token: "test" };
const verified = { success: true, hostname: "design.graphiteeducation.com", action: "turnstile-spin-v2" };
const messages: unknown[] = [];
const env = {
  RECIPIENT: "review@example.org", TURNSTILE_SECRET: "test",
  VISITOR: { limit: async () => ({ success: true }) },
  INBOX: { limit: async () => ({ success: true }) },
  EMAIL: { send: async (mail: unknown) => { messages.push(mail); return { messageId: "test" }; } },
};
const post = (body: unknown = data, site = origin, bindings = env) =>
  worker.fetch(new Request("https://worker.example.org/comments", {
    method: "POST", headers: { ...headers, Origin: site }, body: JSON.stringify(body),
  }), bindings);
const verify = spyOn(globalThis, "fetch");
afterAll(() => verify.mockRestore());
afterEach(() => {
  messages.length = 0;
  verify.mockClear();
});

test("rejects foreign origins, oversized bodies and email routing fields before verification", async () => {
  expect((await post(data, `${origin}.example.com`)).status).toBe(403);
  for (const body of [{ ...data, to: "other@example.org" }, { ...data, design: "../v2" },
    { ...data, comment: "a".repeat(25000) }, { ...data, name: "X\nBcc: someone" }]) {
    expect((await post(body)).status).toBe(400);
  }
  expect(verify).not.toHaveBeenCalled();
  expect(messages).toHaveLength(0);
});

test("requires successful verification for the exact site and action", async () => {
  for (const change of [{ success: false }, { hostname: "localhost" }, { action: "signup" }]) {
    verify.mockResolvedValueOnce(Response.json({ ...verified, ...change }));
    expect((await post()).status).toBe(403);
  }
  expect(messages).toHaveLength(0);
});

test("both limits block mail", async () => {
  const blocked = { limit: async () => ({ success: false }) };
  expect((await post(data, origin, { ...env, VISITOR: blocked })).status).toBe(429);
  expect(verify).not.toHaveBeenCalled();
  verify.mockResolvedValueOnce(Response.json(verified));
  expect((await post(data, origin, { ...env, INBOX: blocked })).status).toBe(429);
  expect(messages).toHaveLength(0);
});

test("sends one escaped comment with a trusted design link", async () => {
  verify.mockResolvedValueOnce(Response.json(verified));
  expect((await post()).status).toBe(204);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    to: env.RECIPIENT, from: { email: "feedback@brain.coleo.app", name: "Systematic UI" },
    text: expect.stringContaining(`${origin}/designs/${data.design}/index.html`),
    html: expect.stringContaining("&lt;b&gt;Change&lt;/b&gt;"),
  });
});
