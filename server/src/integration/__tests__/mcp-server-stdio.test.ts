/**
 * MCP Server Stdio Integration Tests
 *
 * Validates that the MCP server works over stdio the way spawned arms use it.
 */

import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { initDatabase } from "../../db";
import { mkdir, rm, readdir, readFile } from "fs/promises";
import { join } from "path";
import { Database } from "bun:sqlite";
import { Hono } from "hono";
import { createTasksRoutes } from "../../api/routes/tasks";

type JsonRpcMessage = {
  jsonrpc: "2.0";
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

const MCP_REQUEST_TIMEOUT_MS = 15000;
const MCP_TEST_TIMEOUT_MS = 30000;

class JsonRpcClient {
  private child: ReturnType<typeof Bun.spawn>;
  private buffer = "";
  private decoder = new TextDecoder();
  private encoder = new TextEncoder();
  private writer: WritableStreamDefaultWriter<Uint8Array> | null;
  private nodeWritable: { write: (data: string) => void; end?: () => void } | null;
  private pending = new Map<number, (value: JsonRpcMessage) => void>();
  private nextId = 1;
  private readLoop: Promise<void>;
  private stdoutLog = "";
  private stderrLog = "";
  private logLimit = 4000;

  constructor(child: ReturnType<typeof Bun.spawn>) {
    this.child = child;
    this.writer = null;
    this.nodeWritable = null;
    if (this.child.stdin) {
      const stdin = this.child.stdin as unknown as {
        getWriter?: () => WritableStreamDefaultWriter<Uint8Array>;
        write?: (data: string) => void;
        end?: () => void;
      };
      if (stdin.getWriter) {
        this.writer = stdin.getWriter();
      } else if (stdin.write) {
        this.nodeWritable = {
          write: stdin.write.bind(stdin),
          end: stdin.end?.bind(stdin),
        };
      }
    }
    this.readLoop = this.startReadLoop();
    this.startDrain(this.child.stderr);
  }

  private async startReadLoop(): Promise<void> {
    if (!this.child.stdout || typeof this.child.stdout === "number") return;
    const reader = this.child.stdout.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = this.decoder.decode(value, { stream: true });
      this.appendLog("stdout", chunk);
      this.buffer += chunk;
      this.processBuffer();
    }
  }

  private processBuffer(): void {
    while (true) {
      const newlineIndex = this.buffer.indexOf("\n");
      if (newlineIndex === -1) return;
      const line = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (!line) {
        continue;
      }
      try {
        const message = JSON.parse(line) as JsonRpcMessage;
        if (message.id !== undefined && this.pending.has(message.id)) {
          const resolve = this.pending.get(message.id);
          this.pending.delete(message.id);
          resolve?.(message);
        }
      } catch {
        // Ignore malformed JSON
      }
    }
  }

  private async startDrain(
    stream: ReadableStream<Uint8Array> | number | null | undefined
  ): Promise<void> {
    if (!stream || typeof stream === "number") return;
    const reader = stream.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        this.appendLog("stderr", this.decoder.decode(value));
      }
    }
  }

  private appendLog(channel: "stdout" | "stderr", chunk: string): void {
    if (channel === "stdout") {
      this.stdoutLog = (this.stdoutLog + chunk).slice(-this.logLimit);
      return;
    }
    this.stderrLog = (this.stderrLog + chunk).slice(-this.logLimit);
  }

  async request(
    method: string,
    params?: Record<string, unknown>,
    options?: { timeoutMs?: number }
  ): Promise<JsonRpcMessage> {
    const id = this.nextId++;
    const payload: JsonRpcMessage = { jsonrpc: "2.0", id, method, params };
    await this.writeLine(payload);
    const responsePromise = new Promise<JsonRpcMessage>((resolve) => {
      this.pending.set(id, resolve);
    });
    const timeoutMs = options?.timeoutMs ?? MCP_REQUEST_TIMEOUT_MS;
    return Promise.race([
      responsePromise,
      new Promise<JsonRpcMessage>((_, reject) => {
        setTimeout(() => {
          reject(
            new Error(
              `MCP request timed out after ${timeoutMs}ms\n` +
                `--- stderr ---\n${this.stderrLog || "(empty)"}\n` +
                `--- stdout ---\n${this.stdoutLog || "(empty)"}`
            )
          );
        }, timeoutMs);
      }),
    ]);
  }

  async notify(method: string, params?: Record<string, unknown>): Promise<void> {
    const payload: JsonRpcMessage = { jsonrpc: "2.0", method, params };
    await this.writeLine(payload);
  }

  private async writeLine(payload: JsonRpcMessage): Promise<void> {
    const message = JSON.stringify(payload) + "\n";
    if (this.nodeWritable) {
      this.nodeWritable.write(message);
      return;
    }
    if (!this.writer) return;
    await this.writer.write(this.encoder.encode(message));
  }

  async close(): Promise<void> {
    if (this.writer) {
      await this.writer.close();
    }
    this.nodeWritable?.end?.();
    this.child.kill();
    await this.readLoop;
  }
}

describe("MCP Server - Stdio Integration", () => {
  let testDir: string;
  let coleoDir: string;
  let dbPath: string;
  let client: JsonRpcClient | null = null;
  const armId = "arm-stdio-test";

  beforeEach(async () => {
    testDir = join("/tmp", `coleo-mcp-stdio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    coleoDir = join(testDir, ".coleo");
    dbPath = join(coleoDir, "coleo.db");

    await mkdir(coleoDir, { recursive: true });

    const db = await initDatabase(dbPath);
    db.close();
  });

  afterEach(async () => {
    if (client) {
      await client.close();
      client = null;
    }
    try {
      await rm(testDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  async function startServer(apiUrl = "http://127.0.0.1:65534"): Promise<JsonRpcClient> {
    const child = Bun.spawn(
      ["bun", "run", "src/cli/index.ts", "mcp", "serve"],
      {
        cwd: process.cwd(),
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          COLEO_DIR: coleoDir,
          COLEO_DB_PATH: dbPath,
          COLEO_ARM_ID: armId,
          COLEO_PROJECT_ROOT: testDir,
          COLEO_NATS_URL: "nats://127.0.0.1:65535",
          COLEO_API_URL: apiUrl,
          COLEO_MCP_SQLITE_FALLBACK: "1",
        },
      }
    );

    return new JsonRpcClient(child);
  }

  async function initializeHandshake(rpc: JsonRpcClient): Promise<void> {
    const initResponse = await rpc.request(
      "initialize",
      {
        protocolVersion: "2024-11-05",
        clientInfo: { name: "coleo-test", version: "0.0.1" },
        capabilities: {},
      },
      { timeoutMs: MCP_REQUEST_TIMEOUT_MS }
    );

    expect(initResponse.error).toBeUndefined();
    expect(initResponse.result).toBeDefined();

    await rpc.notify("notifications/initialized");
  }

  async function getLatestBrainMessage(): Promise<{ type?: string; from?: string; to?: string; payload?: unknown } | null> {
    const db = new Database(dbPath, { readonly: true });
    const row = db.query(
      "SELECT message_type, from_id, to_id, payload FROM messages WHERE to_id = 'brain' ORDER BY created_at DESC LIMIT 1"
    ).get() as { message_type: string; from_id: string; to_id: string; payload: string } | null;
    db.close();

    if (row) {
      return {
        type: row.message_type,
        from: row.from_id,
        to: row.to_id,
        payload: JSON.parse(row.payload),
      };
    }

    const queueDir = join(coleoDir, "queue", "brain", "pending");
    try {
      const files = await readdir(queueDir);
      const jsonFiles = files.filter((file) => file.endsWith(".json"));
      if (jsonFiles.length === 0) return null;
      const latestFile = jsonFiles.sort().at(-1) as string;
      return JSON.parse(await readFile(join(queueDir, latestFile), "utf-8")) as {
        type?: string;
        from?: string;
        to?: string;
        payload?: unknown;
      };
    } catch {
      return null;
    }
  }

  it("handshakes and lists tools", async () => {
    client = await startServer();
    await initializeHandshake(client);

    const listResponse = await client.request("tools/list", undefined, { timeoutMs: MCP_REQUEST_TIMEOUT_MS });
    expect(listResponse.error).toBeUndefined();

    const result = listResponse.result as { tools: Array<{ name: string }> };
    const toolNames = result.tools.map((tool) => tool.name);
    expect(toolNames).toContain("get_my_instructions");
    expect(toolNames).toContain("claim_task");
    expect(toolNames).toContain("claim_file");
    expect(toolNames).toContain("share_note");
    expect(toolNames).toContain("check_conflicts");
  }, MCP_TEST_TIMEOUT_MS);

  it("pages through the Brain API inventory and searches task text across statuses", async () => {
    const db = await initDatabase(":memory:");
    const app = new Hono<{ Variables: { db: Database } }>();
    app.use("*", async (c, next) => { c.set("db", db); await next(); });
    app.route("/api/tasks", createTasksRoutes());
    const api = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
    try {
      const statuses = ["draft", "pending", "claimed", "in_progress", "completing", "completed", "failed", "blocked", "cancelled"];
      statuses.forEach((status, index) => {
        db.run(`INSERT INTO tasks (id, subject, description, phase, status, blocked_reason)
          VALUES (?, ?, ?, ?, ?, ?)`, [
          `task-${index}`, index === 0 ? "R&D backlog" : "Work",
          index === 5 ? "R&D complete" : "Details", index === 8 ? "R&D" : null, status,
          status === "blocked" ? "Waiting for review" : null,
        ]);
      });
      const rpc = client = await startServer(api.url.origin);
      await initializeHandshake(rpc);
      async function list(args: Record<string, unknown>) {
        const response = await rpc.request("tools/call", { name: "list_tasks", arguments: args });
        const result = response.result as { isError?: boolean; structuredContent: {
          tasks: Array<{ id: string; status: string }>; total: number; nextOffset: number | null;
        } };
        expect(result.isError).not.toBe(true);
        return result.structuredContent;
      }

      const first = await list({ limit: 4 });
      expect(first.total).toBe(9);
      expect(first.nextOffset).toBe(4);
      const rest = await list({ offset: first.nextOffset });
      expect(rest.nextOffset).toBeNull();
      expect([...first.tasks, ...rest.tasks].map(task => task.status).sort()).toEqual([...statuses].sort());
      expect((await list({ query: "r&d" })).total).toBe(3);
      expect((await list({ query: "r&d", status: "completed" })).tasks.map(task => task.id)).toEqual(["task-5"]);
      expect((await list({ query: "no-such-task" })).tasks).toEqual([]);
    } finally {
      await api.stop(true);
      db.close();
    }
  }, MCP_TEST_TIMEOUT_MS);

  it("splits the configured arm's task through the remote API, including a retry after handoff", async () => {
    const db = await initDatabase(":memory:");
    const app = new Hono<{ Variables: { db: Database } }>();
    app.use("*", async (c, next) => { c.set("db", db); await next(); });
    app.route("/api/tasks", createTasksRoutes());
    const api = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
    try {
      db.run("INSERT INTO tasks(id,subject,description,status,assigned_to) VALUES('parent','Import','','claimed',?)", [armId]);
      client = await startServer(api.url.origin);
      await initializeHandshake(client);
      const args = { task_id: "parent", request_id: "extract-parser", tasks: [{
        key: "parser", subject: "Extract parser", description: "Read CSV", context: "Import work",
        outputs: ["parser.ts"], acceptanceCriteria: ["Parses quoted fields"], relation: "blocks_parent",
      }] };
      const split = async () => {
        const reply = await client!.request("tools/call", { name: "split_task", arguments: args });
        expect(reply.error).toBeUndefined();
        const result = reply.result as { isError?: boolean; content: Array<{ text: string }> };
        expect(result.isError).not.toBe(true);
        return JSON.parse(result.content[0]!.text);
      };
      const first = await split();
      expect(first.parentReleased).toBe(true);
      expect(await split()).toEqual(first);
      expect(db.query("SELECT prepared_by,task_id FROM task_handoffs").all())
        .toEqual([{ prepared_by: armId, task_id: first.tasks[0].id }]);
    } finally {
      await api.stop(true);
      db.close();
    }
  }, MCP_TEST_TIMEOUT_MS);

  it("sends status and enqueues message for the brain", async () => {
    const db = new Database(dbPath);
    db.run(
      `INSERT INTO tasks (id, subject, description, status, priority, assigned_to)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ["test-task-1", "Status Report Test", "Test task for status report", "pending", "high", null]
    );
    db.close();

    client = await startServer();
    await initializeHandshake(client);

    // Auto-register the arm via get_task_determination
    await client.request(
      "tools/call",
      { name: "get_task_determination", arguments: {} },
      { timeoutMs: MCP_REQUEST_TIMEOUT_MS }
    );

    const response = await client.request(
      "tools/call",
      {
      name: "submit_status_report",
      arguments: { 
        task_id: "test-task-1",
        status: "on_track",
        summary: "Test status report tool"
      },
      },
      { timeoutMs: MCP_REQUEST_TIMEOUT_MS }
    );

    expect(response.error).toBeUndefined();
    const result = response.result as { content: Array<{ type: string; text: string }> };
    expect(result.content[0]?.text).toContain("Status report");

    const dbRead = new Database(dbPath, { readonly: true });
    const arm = dbRead.query("SELECT id, harness, status FROM arms WHERE id = ?").get(armId) as
      | { id: string; harness: string; status: string }
      | null;
    expect(arm?.id).toBe(armId);
    expect(arm?.harness).toBe("manual");

    dbRead.close();

    const message = await getLatestBrainMessage();
    expect(message?.type).toBe("status_report");
    expect(message?.from).toBe(armId);
    expect(message?.to).toBe("brain");
  }, MCP_TEST_TIMEOUT_MS);

  it("returns pending tasks for the arm", async () => {
    const db = new Database(dbPath);
    db.run(
      `INSERT INTO tasks (id, subject, description, status, priority, assigned_to)
       VALUES (?, ?, ?, ?, ?, ?)`
      , ["task-stdio-1", "Test Task", "Work to do", "pending", "high", null]
    );
    db.close();

    client = await startServer();
    await initializeHandshake(client);

    const response = await client.request(
      "tools/call",
      {
      name: "get_my_instructions",
      arguments: {},
      },
      { timeoutMs: MCP_REQUEST_TIMEOUT_MS }
    );

    expect(response.error).toBeUndefined();
    const result = response.result as { content: Array<{ type: string; text: string }> };
    expect(result.content[0]?.text).toContain("Test Task");
  }, MCP_TEST_TIMEOUT_MS);

  it("claims a file and reports conflicts", async () => {
    client = await startServer();
    await initializeHandshake(client);

    // Auto-register the arm via get_task_determination
    await client.request(
      "tools/call",
      { name: "get_task_determination", arguments: {} },
      { timeoutMs: MCP_REQUEST_TIMEOUT_MS }
    );

    const claimResponse = await client.request(
      "tools/call",
      {
        name: "claim_file",
        arguments: { file_path: "src/mcp/server.ts", claim_type: "write", reason: "Test" },
      },
      { timeoutMs: MCP_REQUEST_TIMEOUT_MS }
    );

    expect(claimResponse.error).toBeUndefined();

    const db = new Database(dbPath, { readonly: true });
    const claim = db.query(
      "SELECT arm_id, claim_type, released_at FROM claims WHERE file_path = ? AND released_at IS NULL"
    ).get("src/mcp/server.ts") as { arm_id: string; claim_type: string; released_at: string | null } | null;
    db.close();

    expect(claim?.arm_id).toBe(armId);
    expect(claim?.claim_type).toBe("write");
    expect(claim?.released_at).toBeNull();

    const conflictResponse = await client.request(
      "tools/call",
      {
        name: "check_conflicts",
        arguments: { file_path: "src/mcp/server.ts" },
      },
      { timeoutMs: MCP_REQUEST_TIMEOUT_MS }
    );

    expect(conflictResponse.error).toBeUndefined();
    const conflictResult = conflictResponse.result as { content: Array<{ type: string; text: string }> };
    expect(conflictResult.content[0]?.text).toContain("claimed by you");
  }, MCP_TEST_TIMEOUT_MS);

  it("shares a note via the brain queue", async () => {
    client = await startServer();
    await initializeHandshake(client);

    const response = await client.request(
      "tools/call",
      {
        name: "share_note",
        arguments: { title: "Test Note", content: "Hello", tags: ["mcp", "test"] },
      },
      { timeoutMs: MCP_REQUEST_TIMEOUT_MS }
    );

    expect(response.error).toBeUndefined();
    const message = await getLatestBrainMessage();
    expect(message?.type).toBe("share_note");
    expect(message?.from).toBe(armId);
    expect(message?.to).toBe("brain");
    const payload = message?.payload as { title?: string; content?: string; tags?: string[] } | undefined;
    expect(payload?.title).toBe("Test Note");
    expect(payload?.content).toBe("Hello");
    expect(payload?.tags).toEqual(["mcp", "test"]);
  }, MCP_TEST_TIMEOUT_MS);

  it("rejects task tools when task_id references a bug", async () => {
    const db = new Database(dbPath);
    db.run(
      `INSERT INTO bugs (id, title, description, source, status, priority)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        "bug-stdio-1",
        "CLI API key mismatch",
        "Tail command fails because COLEO_API_KEY is wrong",
        "arm_reported",
        "open",
        "high",
      ],
    );
    db.close();

    client = await startServer();
    await initializeHandshake(client);

    const response = await client.request(
      "tools/call",
      {
        name: "complete_task",
        arguments: {
          task_id: "bug-stdio-1",
          summary: "Tried to complete via task tool",
          artifacts: [],
        },
      },
      { timeoutMs: MCP_REQUEST_TIMEOUT_MS },
    );

    expect(response.error).toBeUndefined();
    const result = response.result as { content: Array<{ type: string; text: string }> };
    expect(result.content[0]?.text).toContain("matches bug bug-stdio-1");

    const message = await getLatestBrainMessage();
    expect(message).toBeNull();
  }, MCP_TEST_TIMEOUT_MS);

  it("resolves task subject text to a task ID before queueing", async () => {
    const db = new Database(dbPath);
    db.run(
      `INSERT INTO tasks (id, subject, description, status, priority, assigned_to)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        "task-stdio-subject",
        "User can't tail an arm with the CLI because it complains about having the wrong COLEO_API_KEY",
        "Fix auth/key mismatch for CLI tailing",
        "in_progress",
        "high",
        armId,
      ],
    );
    db.close();

    client = await startServer();
    await initializeHandshake(client);

    const response = await client.request(
      "tools/call",
      {
        name: "complete_task",
        arguments: {
          task_id:
            "User can't tail an arm with the CLI because it complains about having the wrong COLEO_API_KEY",
          summary: "Updated API key handoff and confirmed tail works",
          artifacts: [],
        },
      },
      { timeoutMs: MCP_REQUEST_TIMEOUT_MS },
    );

    expect(response.error).toBeUndefined();
    const result = response.result as { content: Array<{ type: string; text: string }> };
    expect(result.content[0]?.text).toContain('Resolved "User can\'t tail an arm');
    expect(result.content[0]?.text).toContain("task-stdio-subject");

    const message = await getLatestBrainMessage();
    expect(message?.type).toBe("task_complete");
    const payload = message?.payload as { taskId?: string } | undefined;
    expect(payload?.taskId).toBe("task-stdio-subject");
  }, MCP_TEST_TIMEOUT_MS);
});
