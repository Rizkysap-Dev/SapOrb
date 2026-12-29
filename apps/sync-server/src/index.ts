import { DurableObject } from "cloudflare:workers";
import { Database, type SqlDriver, type SqlValue } from "@saporb/core";
import { SyncServer } from "./server";

interface Env {
  SYNC: DurableObjectNamespace<SyncObject>;
  ADMIN_TOKEN?: string;
}

function durableDriver(storage: DurableObjectStorage): SqlDriver {
  return {
    async query(sql, params) {
      const cursor = storage.sql.exec(sql, ...params);
      return [...cursor.raw()] as SqlValue[][];
    },
    transaction: (work) => storage.transaction(() => work()),
  };
}

export class SyncObject extends DurableObject<Env> {
  private readonly server: SyncServer;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.server = new SyncServer(new Database(durableDriver(ctx.storage)), env.ADMIN_TOKEN);
    void ctx.blockConcurrencyWhile(() => this.server.start());
  }

  override fetch(request: Request): Promise<Response> {
    return this.server.fetch(request);
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return env.SYNC.getByName("owner").fetch(request);
  },
} satisfies ExportedHandler<Env>;
