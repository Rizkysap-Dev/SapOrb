import {
  type AgentInput,
  activitySchema,
  agentSchema,
  createdAgentSchema,
  deviceSchema,
  type Pairing,
  pairingSchema,
  pairResponseSchema,
  type SyncRequest,
  serverStatusSchema,
  syncResponseSchema,
} from "@saporb/contracts";
import { z } from "zod";
import type { SyncTransport } from "./client";
import { SyncError } from "./codec";

interface FetchInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
}

type Fetch = (url: string, init: FetchInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

const defaultFetch: Fetch = (url, init) => fetch(url, init as never);

export function normalizeServerUrl(value: string): string {
  const url = new URL(value.trim());
  const local = ["localhost", "127.0.0.1", "10.0.2.2"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new SyncError("invalid", "The server address must use HTTPS");
  }
  return url.origin;
}

export function encodePairing({ url, code }: Pairing): string {
  return `saporb://pair?url=${encodeURIComponent(url)}&code=${encodeURIComponent(code)}`;
}

export function parsePairing(text: string): Pairing {
  try {
    const query = text.trim().replace(/^saporb:\/\/pair\?/, "");
    const params = new Map(
      query.split("&").map((part) => {
        const [key = "", value = ""] = part.split("=");
        return [key, decodeURIComponent(value)] as const;
      }),
    );
    const pairing = pairingSchema.parse({ url: params.get("url"), code: params.get("code") });
    return { url: normalizeServerUrl(pairing.url), code: pairing.code };
  } catch {
    throw new SyncError("invalid", "This is not a SapOrb pairing code");
  }
}

async function request<T extends z.ZodType>(
  fetcher: Fetch,
  url: string,
  schema: T,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<z.output<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  let response: Awaited<ReturnType<Fetch>>;
  let payload: unknown;
  try {
    response = await fetcher(url, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers: {
        Accept: "application/json",
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
    payload = await response.json().catch(() => null);
  } catch (error) {
    throw new SyncError("network", error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    const error = (payload as { error?: { code?: string; message?: string } } | null)?.error;
    const message = error?.message ?? `Server responded with ${response.status}`;
    if (response.status === 401) throw new SyncError("unauthorized", message);
    if (error?.code === "reset") throw new SyncError("reset", message);
    if (error?.code === "incompatible") throw new SyncError("incompatible", message);
    throw new SyncError(response.status >= 500 ? "server" : "invalid", message);
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new SyncError("incompatible", "Unexpected server response");
  return parsed.data;
}

export function pairDevice(pairing: Pairing, deviceName: string, fetcher: Fetch = defaultFetch) {
  return request(fetcher, `${normalizeServerUrl(pairing.url)}/api/pair`, pairResponseSchema, {
    body: { code: pairing.code, deviceName },
  });
}

const ok = z.object({ ok: z.literal(true) });

export class SyncApi implements SyncTransport {
  private readonly base: string;

  constructor(
    url: string,
    private readonly token: string,
    private readonly fetcher: Fetch = defaultFetch,
  ) {
    this.base = normalizeServerUrl(url);
  }

  private call<T extends z.ZodType>(path: string, schema: T, method?: string, body?: unknown) {
    return request(this.fetcher, `${this.base}/api${path}`, schema, { method, token: this.token, body });
  }

  status() {
    return this.call("/status", serverStatusSchema);
  }
  sync(body: SyncRequest) {
    return this.call("/sync", syncResponseSchema, "POST", body);
  }
  devices() {
    return this.call("/devices", z.array(deviceSchema));
  }
  revokeDevice(id: string) {
    return this.call(`/devices/${encodeURIComponent(id)}`, ok, "DELETE");
  }
  pairingCode() {
    return this.call("/pairing", z.object({ code: z.string(), expiresAt: z.number() }), "POST", {});
  }
  agents() {
    return this.call("/agents", z.array(agentSchema));
  }
  createAgent(input: AgentInput) {
    return this.call("/agents", createdAgentSchema, "POST", input);
  }
  updateAgent(id: string, input: AgentInput) {
    return this.call(`/agents/${encodeURIComponent(id)}`, agentSchema, "PUT", input);
  }
  revokeAgent(id: string) {
    return this.call(`/agents/${encodeURIComponent(id)}`, ok, "DELETE");
  }
  activity() {
    return this.call("/activity", z.array(activitySchema));
  }
  resolveActivity(id: string, decision: "approve" | "reject" | "undo") {
    return this.call(`/activity/${encodeURIComponent(id)}/${decision}`, activitySchema, "POST", {});
  }
}
