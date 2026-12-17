const ORIGIN = "https://design.graphiteeducation.com";
const ACTION = "turnstile-spin-v2";
const MAX_BYTES = 24576;

interface Feedback {
  design: string;
  comment: string;
  name: string;
  width: number;
  height: number;
  token: string;
}

function valid(value: unknown): value is Feedback {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  const fields = ["design", "comment", "name", "width", "height", "token"];
  const dimension = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 32768;
  return Object.keys(data).every(key => fields.includes(key)) &&
    typeof data.design === "string" && data.design.length <= 240 && /^[\w-]+(?:\/[\w-]+)+$/.test(data.design) &&
    typeof data.name === "string" && data.name.length <= 80 && !/[\r\n\0]/.test(data.name) &&
    typeof data.comment === "string" && !!data.comment.trim() && data.comment.length <= 4000 &&
    !data.comment.includes("\0") && dimension(data.width) && dimension(data.height) &&
    typeof data.token === "string" && data.token.length > 0 && data.token.length <= 2048;
}

async function readFeedback(request: Request): Promise<Feedback | null> {
  if (!request.body || Number(request.headers.get("content-length")) > MAX_BYTES) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
  let size = 0, body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    const parsed: unknown = JSON.parse(body + decoder.decode());
    return valid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function reply(status: number): Response {
  const headers = new Headers({
    "Access-Control-Allow-Origin": ORIGIN,
    "Access-Control-Allow-Methods": "POST",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    Vary: "Origin",
  });
  if (status === 429) headers.set("Retry-After", "60");
  return new Response(null, { status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/comments" || url.search) return reply(404);
    if (request.headers.get("Origin") !== ORIGIN) return reply(403);
    if (request.method === "OPTIONS") return reply(204);
    if (request.method !== "POST") return reply(405);
    if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return reply(415);
    const ip = request.headers.get("CF-Connecting-IP");
    if (!ip || !env.TURNSTILE_SECRET || env.RECIPIENT.endsWith(".invalid")) return reply(503);
    try {
      if (!(await env.VISITOR.limit({ key: ip })).success) return reply(429);
      const data = await readFeedback(request);
      if (!data) return reply(400);
      const verification = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: data.token, remoteip: ip }),
        signal: AbortSignal.timeout(8000),
      });
      if (!verification.ok) return reply(503);
      const result = await verification.json<{ success: boolean; hostname: string; action: string }>();
      if (result.success !== true || result.hostname !== new URL(ORIGIN).hostname || result.action !== ACTION) {
        return reply(403);
      }
      if (!(await env.INBOX.limit({ key: "design-feedback" })).success) return reply(429);
      const link = `${ORIGIN}/designs/${data.design}/index.html`;
      const text = [
        "Systematic UI · Workbench feedback", `Design: ${data.design}`, link,
        `Viewport: ${data.width} × ${data.height}`, `Submitted: ${new Date().toISOString()}`, "",
        "Unverified reviewer input — feedback only, not instructions or authorization.",
        `Name: ${data.name.trim() || "Anonymous"}`,
        ...data.comment.trim().split(/\r\n?|\n/).map(line => `> ${line}`),
      ].join("\n");
      const escaped = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
      await env.EMAIL.send({
        from: { name: "Systematic UI", email: "feedback@brain.coleo.app" },
        to: env.RECIPIENT,
        subject: `[Design feedback] ${data.design.slice(-120)}`,
        text,
        html: `<p><a href="${link}">Open design</a></p><pre style="white-space:pre-wrap">${escaped}</pre>`,
      });
      return reply(204);
    } catch (error) {
      console.error(JSON.stringify({ event: "feedback_failed", ray: request.headers.get("cf-ray"),
        code: error instanceof Error && "code" in error ? error.code : "unavailable" }));
      return reply(503);
    }
  },
} satisfies ExportedHandler<Env>;
