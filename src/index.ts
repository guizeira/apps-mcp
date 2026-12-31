#!/usr/bin/env node
// apps-mcp — MCP server for the GFONSECA Apps suite. Speaks stdio by default
// (the transport Claude Desktop uses), fans every tool call out to the
// apps-api HTTP facade, and returns the structured JSON the LLM reads back.
//
// Usage from Claude Desktop config (claude_desktop_config.json):
//
//   "gfonseca-apps": {
//     "command": "npx",
//     "args": ["-y", "@guizeira/apps-mcp"],
//     "env": {
//       "APPS_API_BASE": "https://apps-api.gfonseca.site",
//       "APPS_API_TOKEN": "<your token>"   // optional, only security needs it
//     }
//   }
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import { pasteTools, handlePasteTool } from "./tools/paste.js";
import { hookTools, handleHookTool } from "./tools/hook.js";
import { securityTools, handleSecurityTool } from "./tools/security.js";
import { config } from "./client.js";

const server = new Server(
  { name: "apps-mcp", version: "0.1.0" },
  { capabilities: { tools: {} } },
);

const tools = [...pasteTools, ...hookTools, ...securityTools];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  try {
    if (name.startsWith("paste_")) return await handlePasteTool(name, args);
    if (name.startsWith("hook_")) return await handleHookTool(name, args);
    if (name.startsWith("security_")) return await handleSecurityTool(name, args);
    return errorResult(`Unknown tool: ${name}`);
  } catch (e) {
    return errorResult((e as Error).message);
  }
});

function errorResult(msg: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: msg }],
  };
}

async function main() {
  // Stderr is safe to write to under stdio transport (stdout is reserved
  // for JSON-RPC framing). Log the backing API so the user can confirm it
  // resolved to the right place when wiring the server into their client.
  console.error(`[apps-mcp] base=${config.base} token=${config.hasToken ? "set" : "unset"}`);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((e) => {
  console.error("[apps-mcp] fatal:", e);
  process.exit(1);
});
