import { Command } from "commander";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createInboxServer } from "../../mcp/inbox";
import { getApiConfig } from "../context";
import { InboxApi } from "../inbox/api";
import { readOperatorConfig } from "../operator-config";
import { resolveOpsSelection } from "../ops-inspect";

async function projectInbox(): Promise<InboxApi> {
  const config = getApiConfig();
  if (process.env.COLEO_API_URL || process.env.COLEO_API_HOST || process.env.COLEO_API_PORT) {
    return new InboxApi(config);
  }
  const { server, config: operator } = await resolveOpsSelection({});
  if (operator.sources.apiKey === "saved") {
    // A target.json override must never carry a different server's saved key.
    const saved = await readOperatorConfig();
    const origin = saved.apiUrl || `http://127.0.0.1:${saved.port || "8080"}`;
    if (new URL(origin).origin === new URL(server).origin && saved.apiKey) {
      config.headers["X-API-Key"] = saved.apiKey;
    }
  } else if (operator.values.apiKey) {
    config.headers["X-API-Key"] = operator.values.apiKey;
  }
  return new InboxApi({ apiUrl: server, headers: config.headers });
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
