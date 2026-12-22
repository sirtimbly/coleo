import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Command } from "commander";

const REEF = "https://coleo.app/api/cli";
const WORKOS = "https://api.workos.com/user_management";
const sessionFile = () => join(homedir(), ".config", "coleo", "reef-session.json");
interface Session {
  access_token: string;
  refresh_token: string;
  clientId: string;
}
interface Device {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

async function exchange(params: Record<string, string>, signal: AbortSignal) {
  const response = await fetch(`${WORKOS}/authenticate`, {
    method: "POST",
    body: new URLSearchParams(params),
    redirect: "error",
    signal,
  });
  const data = (await response.json()) as Partial<Session> & { error?: string };
  if (!response.ok) return { error: data.error || "failed" };
  if (!data.access_token || !data.refresh_token || !params.client_id) throw new Error("Incomplete WorkOS login");
  const session: Session = {
    clientId: params.client_id,
    access_token: data.access_token,
    refresh_token: data.refresh_token,
  };
  const path = sessionFile();
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${crypto.randomUUID()}`;
  await writeFile(temp, JSON.stringify(session), { flag: "wx", mode: 0o600 });
  await rename(temp, path);
  return { session };
}

async function login(signal: AbortSignal): Promise<Session> {
  const config = await fetch(`${REEF}/config`, { signal, redirect: "error" });
  if (!config.ok) throw new Error("Reef CLI sign-in is unavailable");
  const { clientId } = (await config.json()) as { clientId: string };
  if (!clientId) throw new Error("Missing Reef client ID");
  const response = await fetch(`${WORKOS}/authorize/device`, {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId }),
    signal,
    redirect: "error",
  });
  if (!response.ok) throw new Error("Could not start WorkOS device sign-in");
  const device = (await response.json()) as Device;
  console.error(`Sign in at ${device.verification_uri} and confirm code ${device.user_code}`);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(device.expires_in * 1000)]);
  let interval = Math.max(1, device.interval || 5);
  while (!deadline.aborted) {
    await delay(interval * 1000, undefined, { signal: deadline });
    const result = await exchange(
      {
        client_id: clientId,
        device_code: device.device_code,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      },
      deadline,
    );
    if (result.session) return result.session;
    if (result.error === "slow_down") interval++;
    else if (result.error !== "authorization_pending") throw new Error("WorkOS sign-in denied or expired");
  }
  throw new Error("Sign-in expired");
}

async function load(signal: AbortSignal, interactive: boolean): Promise<Session> {
  try {
    return JSON.parse(await readFile(sessionFile(), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && interactive) return login(signal);
    throw new Error("Run coleo-ops auth login first");
  }
}

export async function reefResponse(
  route: string,
  signal: AbortSignal,
  body?: object,
  interactive = false,
): Promise<Response> {
  const session = await load(signal, interactive);
  const send = (token: string) =>
    fetch(`${REEF}/${route}`, {
      signal,
      redirect: "error",
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
  let response = await send(session.access_token);
  if (response.status === 401) {
    await response.body?.cancel();
    const result = await exchange(
      { client_id: session.clientId, grant_type: "refresh_token", refresh_token: session.refresh_token },
      signal,
    );
    if (!result.session) throw new Error("Session expired. Run coleo-ops auth login");
    response = await send(result.session.access_token);
  }
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Reef request failed (HTTP ${response.status})`);
  }
  return response;
}

export async function reefRequest<T>(
  route: string,
  signal: AbortSignal,
  body?: object,
  interactive = false,
): Promise<T> {
  const response = await reefResponse(route, signal, body, interactive);
  return (await response.json()) as T;
}

export function registerReefAuth(program: Command, signal: AbortSignal): void {
  const auth = program.command("auth").description("Manage your coleo.app login");
  for (const action of ["login", "status", "logout"]) {
    auth.command(action).action(async () => {
      if (action === "logout") {
        await rm(sessionFile(), { force: true });
        console.log(program.opts().json ? '{"ok":true}' : "Local Reef session removed");
        return;
      }
      if (action === "login") await login(signal);
      const { email } = await reefRequest<{ email: string }>("me", signal);
      console.log(program.opts().json ? JSON.stringify({ ok: true, email }) : `Signed in to coleo.app as ${email}`);
    });
  }
}
