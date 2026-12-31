// client.ts — tiny HTTP client for apps-api.gfonseca.site. There's no
// business logic here; every helper maps 1:1 to a facade endpoint, so the
// MCP tools in src/tools/* can focus on schema + presentation.
//
// Config comes from env:
//   APPS_API_BASE   default https://apps-api.gfonseca.site
//   APPS_API_TOKEN  required for security tools; if absent, those tools
//                    report the config gap instead of making the request.

const BASE = (process.env.APPS_API_BASE ?? "https://apps-api.gfonseca.site").replace(/\/$/, "");
const TOKEN = process.env.APPS_API_TOKEN?.trim() || "";

export class ApiError extends Error {
  readonly status: number;
  readonly url: string;
  constructor(status: number, url: string, detail: string) {
    super(`apps-api ${status} on ${url}: ${detail}`);
    this.status = status;
    this.url = url;
  }
}

function urlOf(path: string): string {
  return BASE + (path.startsWith("/") ? path : "/" + path);
}

async function req<T>(method: string, path: string, opts: {
  body?: unknown;
  needsToken?: boolean;
  headers?: Record<string, string>;
  timeoutMs?: number;
} = {}): Promise<T> {
  const url = urlOf(path);
  const headers: Record<string, string> = {
    "Accept": "application/json",
    ...(opts.headers ?? {}),
  };
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (opts.needsToken) {
    if (!TOKEN) {
      throw new Error("APPS_API_TOKEN env var not set — required for this tool. Mint one with the `security_create_token` tool, then export it in your MCP client config and restart.");
    }
    headers["Authorization"] = `Bearer ${TOKEN}`;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30_000);
  let resp: Response;
  try {
    resp = await fetch(url, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    throw new Error(`apps-api unreachable at ${url}: ${(e as Error).message}`);
  }
  clearTimeout(timer);

  const text = await resp.text();
  if (!resp.ok) {
    throw new ApiError(resp.status, url, text || resp.statusText);
  }
  if (!text) return undefined as unknown as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    // Some endpoints (e.g. health) may return non-JSON; the generic caller
    // shouldn't drop the body — surface it as `{ raw: ... }` only when a
    // real caller forces that path. Here we assume JSON and throw.
    throw new ApiError(resp.status, url, `non-JSON response: ${text.slice(0, 200)}`);
  }
}

// ---- paste ----

export interface PasteCreateInput {
  content: string;
  lang?: string;
  expire?: "1d" | "7d" | "15d" | "burn";
}
export interface PasteCreateResult {
  id: string;
  url: string;
  raw_url: string;
  expire: string;
  delete_token: string;
}
export interface PasteReadResult { id: string; content: string; }

export const paste = {
  create: (input: PasteCreateInput) =>
    req<PasteCreateResult>("POST", "/v1/paste", { body: input }),
  read:   (id: string) =>
    req<PasteReadResult>("GET", `/v1/paste/${encodeURIComponent(id)}`),
  delete: (id: string, token: string) =>
    req<void>("DELETE", `/v1/paste/${encodeURIComponent(id)}`, {
      headers: { "X-Delete-Token": token },
    }),
};

// ---- hook ----

export interface HookBucket {
  id: string;
  receiver_url: string;
  viewer_url: string;
}
export interface HookCapture {
  id?: string;
  method?: string;
  path?: string;
  headers?: Record<string, string | string[]>;
  body?: string;
  received_at?: string;
  [key: string]: unknown;
}

export const hook = {
  createBucket: () =>
    req<HookBucket>("POST", "/v1/hook/buckets"),
  listRequests: (bucketId: string) =>
    req<HookCapture[]>("GET", `/v1/hook/buckets/${encodeURIComponent(bucketId)}/requests`),
  deleteBucket: (bucketId: string) =>
    req<void>("DELETE", `/v1/hook/buckets/${encodeURIComponent(bucketId)}`),
  clearBucket: (bucketId: string) =>
    req<void>("POST", `/v1/hook/buckets/${encodeURIComponent(bucketId)}/clear`),
};

// ---- security ----
// The scan endpoint is SSE: we consume the stream and collect every event
// into a structured array so the MCP tool can return a single JSON payload.

export interface ScanEvent {
  event: string;
  data: unknown;
}
export interface ScanResult {
  target: string;
  events: ScanEvent[];
  duration_ms: number;
  truncated: boolean;
}

export const security = {
  scan: async (target: string, maxMs = 120_000): Promise<ScanResult> => {
    if (!TOKEN) {
      throw new Error("APPS_API_TOKEN env var not set — required for scans. Mint one with the `security_create_token` tool, then export it in your MCP client config and restart.");
    }
    const url = urlOf("/v1/security/scans");
    const started = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), maxMs);

    let resp: Response;
    try {
      resp = await fetch(url, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
          "Accept": "text/event-stream",
        },
        body: JSON.stringify({ target }),
        signal: ctrl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      throw new Error(`security scan unreachable: ${(e as Error).message}`);
    }

    if (!resp.ok) {
      clearTimeout(timer);
      const body = await resp.text().catch(() => "");
      throw new ApiError(resp.status, url, body || resp.statusText);
    }
    if (!resp.body) {
      clearTimeout(timer);
      return { target, events: [], duration_ms: Date.now() - started, truncated: false };
    }

    const events: ScanEvent[] = [];
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let truncated = false;

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        // Parse complete SSE frames (\n\n). Leave trailing partial in buf.
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const ev = parseSSEFrame(frame);
          if (ev) events.push(ev);
          if (events.length >= 500) { truncated = true; break; }
        }
        if (truncated) break;
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") throw e;
      truncated = true;
    } finally {
      clearTimeout(timer);
    }

    return { target, events, duration_ms: Date.now() - started, truncated };
  },

  createToken: (label?: string) =>
    req<{ token: string; label?: string; scopes: string[]; quota: string }>(
      "POST", "/v1/tokens", { body: label ? { label } : {} }
    ),
};

// parseSSEFrame handles the two fields we care about: `event: X` and
// `data: Y`. Multiple data lines in one frame are concatenated with "\n"
// per SSE spec. Comments (lines starting with ':') are skipped.
function parseSSEFrame(frame: string): ScanEvent | null {
  const lines = frame.split("\n");
  let event = "message";
  const data: string[] = [];
  for (const raw of lines) {
    if (!raw || raw.startsWith(":")) continue;
    const colon = raw.indexOf(":");
    if (colon < 0) continue;
    const field = raw.slice(0, colon);
    const value = raw.slice(colon + 1).replace(/^ /, "");
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  if (data.length === 0) return null;
  const joined = data.join("\n");
  // Try to parse data as JSON; if it isn't, pass the raw string through.
  try {
    return { event, data: JSON.parse(joined) };
  } catch {
    return { event, data: joined };
  }
}

// ---- introspection ----

export interface AppInfo { name: string; title: string; auth: string; endpoints: string[]; }
export const apps = {
  list: () => req<{ apps: AppInfo[] }>("GET", "/v1/apps"),
  health: () => req<{ status: string }>("GET", "/healthz"),
};

export const config = {
  base: BASE,
  hasToken: !!TOKEN,
};
