# @guizeira/apps-mcp

MCP server for the [GFONSECA Apps](https://apps.gfonseca.site) suite.
Gives any MCP-capable client (Claude Desktop, Claude Code, Cline, Goose, …)
a single integration that covers all three of the tools behind the suite:

- **paste** — create / read (burn) / delete pastes on paste.gfonseca.site
- **hook** — mint throwaway webhook capture URLs and list what arrived
- **security** — run the security scanner against a target host (token-gated)

Under the hood it speaks HTTP to [apps-api.gfonseca.site](https://apps-api.gfonseca.site).
The MCP holds no secrets other than your scanner token; the facade does
rate limiting and auth. Both are open source.

## Install

Nothing to install — point your MCP client at it with `npx`:

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "gfonseca-apps": {
      "command": "npx",
      "args": ["-y", "@guizeira/apps-mcp"],
      "env": {
        "APPS_API_TOKEN": "<your token for the security scanner — optional>"
      }
    }
  }
}
```

### Claude Code (`claude mcp add`)

```bash
claude mcp add gfonseca-apps -- npx -y @guizeira/apps-mcp
# optional:
claude mcp add gfonseca-apps -- npx -y @guizeira/apps-mcp \
  --env APPS_API_TOKEN=...
```

## Tools

| Tool | Auth | Description |
|------|------|-------------|
| `paste_create` | none | Create a paste. `expire`: `1d` / `7d` / `15d` / `burn`. |
| `paste_read` | none | Read a paste. If `burn`, this destroys it. |
| `paste_delete` | none | Delete a paste with its `delete_token`. |
| `hook_create_bucket` | none | Mint a webhook capture URL. |
| `hook_list_requests` | none | List captured requests for a bucket. |
| `hook_clear_bucket` | none | Drop a bucket's captures but keep it live. |
| `hook_delete_bucket` | none | Destroy a bucket. |
| `security_create_token` | none | Issue an API token for the scanner. |
| `security_scan` | **token** | Scan a target host (TLS, headers, CVEs). |

## Getting a token

```bash
# ask Claude / Claude Code:
"use security_create_token with label 'my-laptop'"

# or curl it directly:
curl -X POST https://apps-api.gfonseca.site/v1/tokens \
  -H "Content-Type: application/json" \
  -d '{"label":"my-laptop"}'
```

Then paste it into your MCP config under `APPS_API_TOKEN`.

## Env

| Var | Default | Notes |
|-----|---------|-------|
| `APPS_API_BASE` | `https://apps-api.gfonseca.site` | For local dev / hairpin. |
| `APPS_API_TOKEN` | *(unset)* | Required only for `security_scan`. |

## Dev

```bash
npm install
npm run build
APPS_API_BASE=http://127.0.0.1:8080 node dist/index.js
```

Verified against [guizeira/apps-api](https://github.com/guizeira/apps-api)
v1.
