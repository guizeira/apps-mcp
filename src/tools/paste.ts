// Paste tools — create / read (burns) / delete. Each is a thin wrapper
// around client.paste.* with input validation and a human-readable response
// shape so Claude can present the output to the user without extra massaging.
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { paste } from "../client.js";

export const pasteTools: Tool[] = [
  {
    name: "paste_create",
    description:
      "Create a paste at paste.gfonseca.site. Content is the text body (up to 512 KiB). " +
      "expire controls lifetime: 1d (default), 7d, 15d, or 'burn' for burn-after-read. " +
      "Returns the public viewer URL, a raw-text URL, and the paste id.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "Paste body (text)." },
        lang: { type: "string", description: "Optional syntax hint (bash, go, json, etc)." },
        expire: {
          type: "string",
          enum: ["1d", "7d", "15d", "burn"],
          description: "Lifetime. 'burn' = deleted on first read.",
        },
      },
      required: ["content"],
    },
  },
  {
    name: "paste_read",
    description:
      "Read a paste's raw content by id. If the paste was created with expire='burn', " +
      "this call destroys it and a second read returns 404. Content is returned as text.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Paste id (hex string from paste_create)." },
      },
      required: ["id"],
    },
  },
  {
    name: "paste_delete",
    description:
      "Delete a paste before expiry. Requires the delete_token that was issued at creation.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        delete_token: { type: "string" },
      },
      required: ["id", "delete_token"],
    },
  },
];

export async function handlePasteTool(name: string, args: Record<string, unknown>) {
  if (name === "paste_create") {
    const content = String(args.content ?? "");
    if (!content) throw new Error("content is required");
    const expire = args.expire as "1d" | "7d" | "15d" | "burn" | undefined;
    const r = await paste.create({
      content,
      lang: args.lang ? String(args.lang) : undefined,
      expire,
    });
    return ok({
      id: r.id,
      url: r.url,
      raw_url: r.raw_url,
      expire: r.expire,
      burn: r.expire === "burn",
      delete_token: r.delete_token || null,
    });
  }

  if (name === "paste_read") {
    const id = String(args.id ?? "");
    if (!id) throw new Error("id is required");
    const r = await paste.read(id);
    return ok({ id: r.id, content: r.content });
  }

  if (name === "paste_delete") {
    const id = String(args.id ?? "");
    const token = String(args.delete_token ?? "");
    if (!id || !token) throw new Error("id and delete_token are required");
    await paste.delete(id, token);
    return ok({ deleted: id });
  }

  throw new Error(`unknown paste tool: ${name}`);
}

function ok(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
}
