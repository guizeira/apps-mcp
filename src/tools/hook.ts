// Hook tools — webhook debugger. Create a bucket, list the requests it has
// captured, clear or destroy it. SSE streaming is deliberately left out of
// MCP: the model asks "any requests yet?" by calling hook_list_requests
// again rather than holding a long-lived stream open.
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { hook } from "../client.js";

export const hookTools: Tool[] = [
  {
    name: "hook_create_bucket",
    description:
      "Create a throwaway webhook capture URL at hook.gfonseca.site. Point any " +
      "service (Stripe, GitHub, your script) at the returned receiver_url and it " +
      "will record every incoming request with headers, body and method.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "hook_list_requests",
    description:
      "List the captured requests for a hook bucket. Returns them most-recent first.",
    inputSchema: {
      type: "object",
      properties: {
        bucket_id: { type: "string", description: "Bucket id returned by hook_create_bucket." },
      },
      required: ["bucket_id"],
    },
  },
  {
    name: "hook_clear_bucket",
    description: "Drop every captured request from a bucket; the bucket itself stays usable.",
    inputSchema: {
      type: "object",
      properties: { bucket_id: { type: "string" } },
      required: ["bucket_id"],
    },
  },
  {
    name: "hook_delete_bucket",
    description: "Destroy a bucket entirely. New requests to its URL will 404.",
    inputSchema: {
      type: "object",
      properties: { bucket_id: { type: "string" } },
      required: ["bucket_id"],
    },
  },
];

export async function handleHookTool(name: string, args: Record<string, unknown>) {
  if (name === "hook_create_bucket") {
    const b = await hook.createBucket();
    return ok({
      id: b.id,
      receiver_url: b.receiver_url,
      viewer_url: b.viewer_url,
      hint: `Send any HTTP method to ${b.receiver_url} and call hook_list_requests with bucket_id="${b.id}" to see what arrived.`,
    });
  }

  if (name === "hook_list_requests") {
    const id = String(args.bucket_id ?? "");
    if (!id) throw new Error("bucket_id is required");
    const reqs = await hook.listRequests(id);
    return ok({
      bucket_id: id,
      count: reqs.length,
      requests: reqs,
    });
  }

  if (name === "hook_clear_bucket") {
    const id = String(args.bucket_id ?? "");
    if (!id) throw new Error("bucket_id is required");
    await hook.clearBucket(id);
    return ok({ cleared: id });
  }

  if (name === "hook_delete_bucket") {
    const id = String(args.bucket_id ?? "");
    if (!id) throw new Error("bucket_id is required");
    await hook.deleteBucket(id);
    return ok({ deleted: id });
  }

  throw new Error(`unknown hook tool: ${name}`);
}

function ok(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
}
