import {
  agentInputSchema,
  pairRequestSchema,
  SYNC_PROTOCOL,
  type SyncDevice,
  syncRequestSchema,
} from "@saporb/contracts";
import { createActionRunner, type Database, type Runtime } from "@saporb/core";
import { AgentService } from "./agents";
import { bearer, HttpError, json, parse, readJson } from "./http";
import { McpServer } from "./mcp";
import { Store } from "./store";
import { SyncService } from "./sync";
import { hashToken, newToken, sameSecret } from "./tokens";

const PAIRING_TTL = 10 * 60_000;

export class SyncServer {
  private readonly store: Store;
  private readonly sync: SyncService;
  private readonly agents: AgentService;
  private readonly mcp: McpServer;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    db: Database,
    private readonly adminToken: string | undefined,
    private readonly runtime: Runtime = { now: () => Date.now(), newId: () => crypto.randomUUID() },
  ) {
    this.store = new Store(db);
    this.sync = new SyncService(this.store, runtime);
    const runner = createActionRunner(db, runtime);
    this.agents = new AgentService(this.store, this.sync, runner, runtime);
    this.mcp = new McpServer(runner, this.agents);
  }

  async start(): Promise<void> {
    await this.store.migrate();
    await this.agents.installCapture();
  }

  /** Handles one request at a time so every operation sees a consistent database. */
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health")
      return json({ ok: true, service: "saporb-sync", protocol: SYNC_PROTOCOL });
    try {
      const body = ["POST", "PUT"].includes(request.method) ? await readJson(request) : undefined;
      const run = this.queue.then(() => this.route(request, url.pathname, body));
      this.queue = run.catch(() => undefined);
      return await run;
    } catch (error) {
      if (error instanceof HttpError) {
        return json({ error: { code: error.code, message: error.message } }, error.status);
      }
      console.error(error);
      return json({ error: { code: "server", message: "Internal server error" } }, 500);
    }
  }

  private async route(request: Request, path: string, body: unknown): Promise<Response> {
    const method = request.method;
    const token = bearer(request);

    if (path === "/mcp") {
      if (method !== "POST")
        return json({ error: { code: "method", message: "Use POST" } }, 405, { Allow: "POST" });
      const origin = request.headers.get("Origin");
      if (origin && origin !== new URL(request.url).origin) {
        throw new HttpError(403, "forbidden", "Cross-origin requests are not allowed");
      }
      const agent = token ? await this.agents.authenticate(token) : null;
      if (!agent) throw new HttpError(401, "unauthorized", "A valid agent token is required");
      return this.mcp.handle(agent, body);
    }

    if (path === "/api/pair" && method === "POST")
      return json(await this.pair(parse(pairRequestSchema, body)));

    if (path === "/api/admin/pairing" && method === "POST") {
      if (
        !token ||
        !this.adminToken ||
        this.adminToken.length < 32 ||
        !(await sameSecret(token, this.adminToken))
      ) {
        throw new HttpError(401, "unauthorized", "A valid admin token is required");
      }
      return json(await this.createPairing());
    }

    if (!path.startsWith("/api/")) throw new HttpError(404, "not_found", "Not found");
    const device = await this.authenticateDevice(token);
    const [, , resource, id, action, ...extra] = path.split("/");
    if (extra.length > 0) throw new HttpError(404, "not_found", "Not found");
    const route = `${method} ${resource}${id ? "/:id" : ""}${action ? "/:action" : ""}`;

    switch (route) {
      case "GET status":
        return json({
          protocol: SYNC_PROTOCOL,
          epoch: await this.sync.epoch(),
          initialized: await this.sync.initialized(),
          encryption: await this.sync.encryption(),
          pendingApprovals: await this.agents.pendingCount(),
        });
      case "POST sync": {
        const protocol = (body as { protocol?: unknown } | null)?.protocol;
        if (protocol !== SYNC_PROTOCOL) {
          throw new HttpError(426, "incompatible", "Update the app or the sync server");
        }
        return json(await this.sync.sync(parse(syncRequestSchema, body)));
      }
      case "POST pairing":
        return json(await this.createPairing());
      case "GET devices":
        return json(await this.devices(device));
      case "DELETE devices/:id":
        await this.store.sql("DELETE FROM devices WHERE id = ?", id as string);
        return json({ ok: true });
      case "GET agents":
        return json(await this.agents.list());
      case "POST agents":
        if (await this.sync.encryption()) {
          throw new HttpError(409, "conflict", "Agents are unavailable with end-to-end encryption");
        }
        return json(await this.agents.create(parse(agentInputSchema, body)), 201);
      case "PUT agents/:id":
        return json(await this.agents.update(id as string, parse(agentInputSchema, body)));
      case "DELETE agents/:id":
        await this.agents.revoke(id as string);
        return json({ ok: true });
      case "GET activity":
        return json(await this.agents.activity());
      case "POST activity/:id/:action":
        return json(await this.agents.resolve(id as string, action as string));
      default:
        throw new HttpError(404, "not_found", "Not found");
    }
  }

  private async createPairing() {
    const code = newToken("pair");
    const now = this.runtime.now();
    const expiresAt = now + PAIRING_TTL;
    await this.store.sql("DELETE FROM pairing_codes WHERE expires_at <= ?", now);
    await this.store.sql(
      "INSERT INTO pairing_codes (hash, expires_at) VALUES (?, ?)",
      await hashToken(code),
      expiresAt,
    );
    return { code, expiresAt };
  }

  private async pair({ code, deviceName }: { code: string; deviceName: string }) {
    const hash = await hashToken(code);
    const [row] = await this.store.sql("DELETE FROM pairing_codes WHERE hash = ? RETURNING expires_at", hash);
    if (!row || Number(row[0]) <= this.runtime.now()) {
      throw new HttpError(401, "unauthorized", "This pairing code is invalid or has expired");
    }
    const deviceId = this.runtime.newId();
    const token = newToken("saporb_device");
    await this.store.sql(
      "INSERT INTO devices (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)",
      deviceId,
      deviceName,
      await hashToken(token),
      this.runtime.now(),
    );
    return { deviceId, token };
  }

  private async authenticateDevice(token: string | null): Promise<string> {
    const [row] = token
      ? await this.store.sql("SELECT id FROM devices WHERE token_hash = ?", await hashToken(token))
      : [];
    if (!row) throw new HttpError(401, "unauthorized", "A valid device token is required");
    const id = String(row[0]);
    await this.store.sql("UPDATE devices SET last_used_at = ? WHERE id = ?", this.runtime.now(), id);
    return id;
  }

  private async devices(current: string): Promise<SyncDevice[]> {
    const rows = await this.store.sql(
      "SELECT id, name, created_at, last_used_at FROM devices ORDER BY created_at",
    );
    return rows.map(([id, name, createdAt, lastUsedAt]) => ({
      id: String(id),
      name: String(name),
      createdAt: Number(createdAt),
      lastUsedAt: lastUsedAt === null ? null : Number(lastUsedAt),
      current: id === current,
    }));
  }
}
