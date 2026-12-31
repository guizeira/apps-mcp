// Security tools — wraps the token-gated scanner. A scan is a long request
// (up to ~2 min); the client already collects the SSE frames, and we return
// a compact structured summary the model can read without wading through
// every raw event.
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { security } from "../client.js";

export const securityTools: Tool[] = [
  {
    name: "security_create_token",
    description:
      "Mint an API token for the security scanner. Returns a 32-hex secret; save it " +
      "and set APPS_API_TOKEN in the MCP client's env for subsequent scans. One token " +
      "per machine is the usual pattern; there's no account to tie them to.",
    inputSchema: {
      type: "object",
      properties: {
        label: { type: "string", description: "Free-form note (shows up in logs; not required)." },
      },
    },
  },
  {
    name: "security_scan",
    description:
      "Run the security scanner against a target host. Streams findings for up to 2 min " +
      "then returns them all at once: TLS posture, header hygiene, open ports, known CVEs. " +
      "Requires APPS_API_TOKEN in the MCP client env.",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "Domain or IP, e.g. example.com or 1.2.3.4" },
        max_seconds: {
          type: "number",
          description: "Optional cap on scan duration (default 120, max 180).",
        },
      },
      required: ["target"],
    },
  },
];

export async function handleSecurityTool(name: string, args: Record<string, unknown>) {
  if (name === "security_create_token") {
    const label = args.label ? String(args.label) : undefined;
    const r = await security.createToken(label);
    return ok({
      token: r.token,
      label: r.label,
      scopes: r.scopes,
      quota: r.quota,
      hint: "Save this token. Set APPS_API_TOKEN in your MCP client config and restart.",
    });
  }

  if (name === "security_scan") {
    const target = String(args.target ?? "");
    if (!target) throw new Error("target is required");
    const maxSeconds = Math.min(180, Math.max(5, Number(args.max_seconds ?? 120)));
    const r = await security.scan(target, maxSeconds * 1000);

    // Group events by type so the model can scan the summary without
    // walking every frame.
    const byEvent = new Map<string, unknown[]>();
    for (const e of r.events) {
      const arr = byEvent.get(e.event) ?? [];
      arr.push(e.data);
      byEvent.set(e.event, arr);
    }
    const summary: Record<string, { count: number; items: unknown[] }> = {};
    for (const [k, items] of byEvent) {
      summary[k] = { count: items.length, items };
    }

    return ok({
      target: r.target,
      duration_ms: r.duration_ms,
      event_count: r.events.length,
      truncated: r.truncated,
      summary,
    });
  }

  throw new Error(`unknown security tool: ${name}`);
}

function ok(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
}
