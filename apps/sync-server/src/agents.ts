import {
  type ActivityStatus,
  type Agent,
  type AgentActivity,
  type agentInputSchema,
  type EntityRecord,
  permissionsSchema,
  SYNC_ENTITIES,
  type SyncEntity,
} from "@saporb/contracts";
import {
  ActionError,
  type ActionRunner,
  type AnyAction,
  type Caller,
  entityTables,
  isSyncEntity,
  readEntity,
  type Transaction,
  writeEntity,
} from "@saporb/core";
import { getTableColumns, getTableName } from "drizzle-orm";
import type { z } from "zod";
import { HttpError } from "./http";
import type { Store } from "./store";
import type { SyncService } from "./sync";
import { hashToken, newToken } from "./tokens";

interface Change {
  entity: SyncEntity;
  id: string;
  before: EntityRecord | null;
  after: number;
}

const AGENT_COLUMNS = "id, name, permissions, require_approval, created_at, last_used_at";
const ACTIVITY_COLUMNS = "id, agent_id, agent_name, action, input, status, created_at, error";

function toAgent(row: unknown[]): Agent {
  return {
    id: String(row[0]),
    name: String(row[1]),
    permissions: permissionsSchema.parse(JSON.parse(String(row[2]))),
    requireApproval: row[3] === 1,
    createdAt: Number(row[4]),
    lastUsedAt: row[5] === null ? null : Number(row[5]),
  };
}

function toActivity(row: unknown[]): AgentActivity {
  return {
    id: String(row[0]),
    agentId: String(row[1]),
    agentName: String(row[2]),
    action: String(row[3]),
    input: JSON.parse(String(row[4])),
    status: row[5] as ActivityStatus,
    createdAt: Number(row[6]),
    error: row[7] === null ? null : String(row[7]),
  };
}

export function callerFor(agent: Agent): Caller {
  return {
    actor: `agent:${agent.id}`,
    can: (scope, access) => {
      if (scope === "profile") return access === "read";
      const level = agent.permissions[scope] ?? "none";
      return level === "write" || (level === "read" && access === "read");
    },
  };
}

export class AgentService {
  constructor(
    private readonly store: Store,
    private readonly sync: SyncService,
    private readonly runner: ActionRunner,
    private readonly runtime: { now(): number; newId(): string },
  ) {}

  /** Records the previous state of every row changed while an agent action runs. */
  async installCapture(): Promise<void> {
    for (const entity of SYNC_ENTITIES) {
      const table = entityTables[entity];
      const name = getTableName(table);
      const columns = Object.values(getTableColumns(table)).map(
        (column) => `'${column.name}', OLD."${column.name}"`,
      );
      const active = "WHEN EXISTS (SELECT 1 FROM server_meta WHERE key = 'capture')";
      await this.store.sql(`DROP TRIGGER IF EXISTS capture_${name}_update`);
      await this.store.sql(`DROP TRIGGER IF EXISTS capture_${name}_insert`);
      await this.store.sql(
        `CREATE TRIGGER capture_${name}_update BEFORE UPDATE ON "${name}" ${active} BEGIN
          INSERT INTO undo_capture (entity, id, before) VALUES ('${entity}', OLD.id, json_object(${columns.join(", ")}));
        END`,
      );
      await this.store.sql(
        `CREATE TRIGGER capture_${name}_insert AFTER INSERT ON "${name}" ${active} BEGIN
          INSERT INTO undo_capture (entity, id, before) VALUES ('${entity}', NEW.id, NULL);
        END`,
      );
    }
  }

  async list(): Promise<Agent[]> {
    return (await this.store.sql(`SELECT ${AGENT_COLUMNS} FROM agents ORDER BY created_at`)).map(toAgent);
  }

  async get(id: string): Promise<Agent> {
    const [row] = await this.store.sql(`SELECT ${AGENT_COLUMNS} FROM agents WHERE id = ?`, id);
    if (!row) throw new HttpError(404, "not_found", "Agent not found");
    return toAgent(row);
  }

  async authenticate(token: string): Promise<Agent | null> {
    const [row] = await this.store.sql(
      `SELECT ${AGENT_COLUMNS} FROM agents WHERE token_hash = ?`,
      await hashToken(token),
    );
    if (!row) return null;
    const agent = toAgent(row);
    await this.store.sql("UPDATE agents SET last_used_at = ? WHERE id = ?", this.runtime.now(), agent.id);
    return agent;
  }

  async create(input: z.output<typeof agentInputSchema>) {
    const id = this.runtime.newId();
    const token = newToken("saporb_agent");
    await this.store.sql(
      `INSERT INTO agents (id, name, token_hash, permissions, require_approval, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      input.name,
      await hashToken(token),
      JSON.stringify(input.permissions),
      input.requireApproval ? 1 : 0,
      this.runtime.now(),
    );
    return { agent: await this.get(id), token };
  }

  async update(id: string, input: z.output<typeof agentInputSchema>): Promise<Agent> {
    await this.get(id);
    await this.store.sql(
      "UPDATE agents SET name = ?, permissions = ?, require_approval = ? WHERE id = ?",
      input.name,
      JSON.stringify(input.permissions),
      input.requireApproval ? 1 : 0,
      id,
    );
    return this.get(id);
  }

  async revoke(id: string): Promise<void> {
    await this.get(id);
    await this.store.sql("DELETE FROM agents WHERE id = ?", id);
    await this.store.sql(
      "UPDATE activity SET status = 'rejected' WHERE agent_id = ? AND status = 'pending'",
      id,
    );
  }

  async run(agent: Agent, action: AnyAction, input: unknown, requestId?: string): Promise<unknown> {
    const caller = callerFor(agent);
    if (action.access === "read") return this.runner.execute(action, input, { caller });
    if (!caller.can?.(action.scope, "write")) {
      throw new ActionError("forbidden", `${agent.name} may not run ${action.name}`);
    }
    if (requestId) {
      const [previous] = await this.store.sql(
        `SELECT ${ACTIVITY_COLUMNS} FROM activity WHERE agent_id = ? AND request_id = ?`,
        agent.id,
        requestId,
      );
      if (previous) {
        const activity = toActivity(previous);
        if (activity.action !== action.name) {
          throw new ActionError("conflict", "This request ID was used for another action");
        }
        if (activity.status !== "applied") return { status: activity.status, activityId: activity.id };
        return this.runner.execute(action, input, { caller, requestId: `${agent.id}:${requestId}` });
      }
    }

    const id = this.runtime.newId();
    if (agent.requireApproval) {
      const parsed = action.input.safeParse(input);
      if (!parsed.success) throw new ActionError("invalid_input", parsed.error.message);
      await this.insertActivity(id, agent, action.name, input, "pending", null, requestId);
      return { status: "pending_approval", activityId: id };
    }
    return this.apply(agent, action, input, requestId, (changes) =>
      this.insertActivity(id, agent, action.name, input, "applied", changes, requestId),
    );
  }

  private async insertActivity(
    id: string,
    agent: Agent,
    action: string,
    input: unknown,
    status: ActivityStatus,
    changes: Change[] | null,
    requestId?: string,
  ) {
    await this.store.sql(
      `INSERT INTO activity (id, agent_id, agent_name, action, input, status, changes, request_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      agent.id,
      agent.name,
      action,
      JSON.stringify(input ?? {}),
      status,
      changes ? JSON.stringify(changes) : null,
      requestId ?? null,
      this.runtime.now(),
    );
    await this.store.sql(
      `DELETE FROM activity WHERE status != 'pending' AND id NOT IN
       (SELECT id FROM activity ORDER BY created_at DESC LIMIT 500)`,
    );
  }

  private apply(
    agent: Agent,
    action: AnyAction,
    input: unknown,
    requestId: string | undefined,
    record: (changes: Change[]) => Promise<void>,
  ): Promise<unknown> {
    return this.runner.execute(action, input, {
      caller: callerFor(agent),
      requestId: requestId ? `${agent.id}:${requestId}` : undefined,
      hooks: {
        before: async () => {
          await this.store.sql("DELETE FROM undo_capture");
          await this.store.setMeta("capture", "1");
        },
        after: async (tx) => {
          await this.store.setMeta("capture", null);
          const captured = await this.store.sql("SELECT entity, id, before FROM undo_capture ORDER BY seq");
          await this.store.sql("DELETE FROM undo_capture");
          const seen = new Set<string>();
          const changes: Change[] = [];
          for (const [entity, id, before] of captured) {
            if (typeof entity !== "string" || !isSyncEntity(entity)) continue;
            const key = `${entity}:${id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            let after = await readEntity(tx, entity, String(id));
            if (!after) continue;
            const previous = before === null ? null : fromColumns(entity, JSON.parse(String(before)));
            if (previous && after.updatedAt <= previous.updatedAt) {
              after = { ...after, updatedAt: previous.updatedAt + 1 };
              await writeEntity(tx, entity, after);
            }
            changes.push({ entity, id: String(id), before: previous, after: after.updatedAt });
          }
          await this.sync.publish(tx);
          await record(changes);
        },
      },
    });
  }

  async activity(): Promise<AgentActivity[]> {
    const rows = await this.store.sql(
      `SELECT ${ACTIVITY_COLUMNS} FROM activity ORDER BY status = 'pending' DESC, created_at DESC LIMIT 100`,
    );
    return rows.map(toActivity);
  }

  async pendingCount(): Promise<number> {
    const [row] = await this.store.sql("SELECT count(*) FROM activity WHERE status = 'pending'");
    return Number(row?.[0] ?? 0);
  }

  private async findActivity(id: string) {
    const [row] = await this.store.sql(
      `SELECT ${ACTIVITY_COLUMNS}, changes, request_id FROM activity WHERE id = ?`,
      id,
    );
    if (!row) throw new HttpError(404, "not_found", "Activity not found");
    return {
      activity: toActivity(row),
      changes: row[8] === null ? [] : (JSON.parse(String(row[8])) as Change[]),
      requestId: row[9] === null ? undefined : String(row[9]),
    };
  }

  async resolve(id: string, decision: string): Promise<AgentActivity> {
    const { activity, changes, requestId } = await this.findActivity(id);
    const expect = (status: ActivityStatus) => {
      if (activity.status !== status)
        throw new HttpError(409, "conflict", `This change is ${activity.status}`);
    };
    if (decision === "reject") {
      expect("pending");
      await this.store.sql("UPDATE activity SET status = 'rejected' WHERE id = ?", id);
    } else if (decision === "approve") {
      expect("pending");
      const agent = await this.get(activity.agentId);
      const action = this.runner.list().find((item) => item.name === activity.action);
      try {
        if (!action) throw new ActionError("unknown_action", `Unknown action: ${activity.action}`);
        await this.apply(agent, action, activity.input, requestId, async (applied) => {
          await this.store.sql(
            "UPDATE activity SET status = 'applied', changes = ? WHERE id = ?",
            JSON.stringify(applied),
            id,
          );
        });
      } catch (error) {
        if (!(error instanceof ActionError)) throw error;
        await this.store.sql(
          "UPDATE activity SET status = 'failed', error = ? WHERE id = ?",
          error.message,
          id,
        );
      }
    } else if (decision === "undo") {
      expect("applied");
      await this.store.db.transaction((tx) => this.undo(tx, id, changes));
    } else {
      throw new HttpError(404, "not_found", "Unknown decision");
    }
    return (await this.findActivity(id)).activity;
  }

  private async undo(tx: Transaction, id: string, changes: Change[]): Promise<void> {
    const now = this.runtime.now();
    for (const change of changes) {
      const current = await readEntity(tx, change.entity, change.id);
      if (!current || current.updatedAt !== change.after) {
        throw new HttpError(409, "conflict", "This data changed after the agent's action");
      }
      if (!change.before && (await this.inUse(change, changes))) {
        throw new HttpError(409, "conflict", "Other data now depends on this change");
      }
      const updatedAt = Math.max(now, current.updatedAt + 1);
      const restored = change.before
        ? { ...change.before, updatedAt }
        : { ...current, updatedAt, deletedAt: updatedAt };
      await writeEntity(tx, change.entity, restored);
      await this.store.sql(
        "INSERT INTO change_log (entity, entity_id, changed_at) VALUES (?, ?, ?)",
        change.entity,
        change.id,
        updatedAt,
      );
    }
    await this.sync.publish(tx);
    await this.store.sql("UPDATE activity SET status = 'undone' WHERE id = ?", id);
  }

  private async inUse(change: Change, changes: Change[]): Promise<boolean> {
    let rows: unknown[][] = [];
    if (change.entity === "account") {
      rows = await this.store.sql(
        "SELECT id FROM ledger_entries WHERE deleted_at IS NULL AND (from_account_id = ? OR to_account_id = ?)",
        change.id,
        change.id,
      );
    } else if (change.entity === "category") {
      rows = await this.store.sql(
        `SELECT id FROM ledger_entries WHERE deleted_at IS NULL AND category_id = ?
         UNION ALL SELECT id FROM category_limits WHERE deleted_at IS NULL AND category_id = ?`,
        change.id,
        change.id,
      );
    }
    return rows.some(([id]) => !changes.some((other) => other.id === id && !other.before));
  }
}

function fromColumns(entity: SyncEntity, row: Record<string, unknown>): EntityRecord {
  const out: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(getTableColumns(entityTables[entity]))) {
    const value = row[column.name];
    out[key] = value === null || value === undefined ? null : column.mapFromDriverValue(value);
  }
  return out as EntityRecord;
}
