import { Command } from "commander";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createInboxServer } from "../../mcp/inbox";
import { getApiConfig } from "../context";
import { InboxApi } from "../inbox/api";
import { readOperatorConfig } from "../operator-config";
import { resolveOpsSelection } from "../ops-inspect";

async function projectInbox(): Promise<InboxApi> {
  const config = getApiConfig();
  const envTarget = process.env.COLEO_API_URL || process.env.COLEO_API_HOST || process.env.COLEO_API_PORT;
  if (!envTarget) {
    const { server, config: operator } = await resolveOpsSelection({});
    config.apiUrl = server;
    if (operator.sources.apiKey !== "saved" && operator.values.apiKey) {
      config.headers["X-API-Key"] = operator.values.apiKey;
    }
  }
  if (!config.headers["X-API-Key"]) {
    // Both environment and target.json overrides can select a different server.
    const saved = await readOperatorConfig();
    const origin = saved.apiUrl || `http://127.0.0.1:${saved.port || "8080"}`;
    if (saved.apiKey && new URL(origin).origin === new URL(config.apiUrl).origin) {
      config.headers["X-API-Key"] = saved.apiKey;
    }
  }
  return new InboxApi(config);
}

export function registerMcpCommands(program: Command): void {
  const mcpCmd = program.command("mcp").description("MCP server commands");

  mcpCmd
    .command("inbox")
    .description("Connect your interactive agent to the Coleo Inbox over stdio (COLEO_API_URL, COLEO_API_KEY)")
    .action(async () => {
      await createInboxServer(await projectInbox()).connect(new StdioServerTransport());
    });

  mcpCmd
    .command("serve")
    .description("Run the MCP server (used by arms)")
    .action(async () => {
      const { runMcpServer } = await import("../../mcp");
      await runMcpServer();
    });
}
