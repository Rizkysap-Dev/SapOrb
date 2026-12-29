import type { Database, SqlValue } from "@saporb/core";

const TABLES = [
  `CREATE TABLE IF NOT EXISTS server_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sync_records (
    entity TEXT NOT NULL, id TEXT NOT NULL, updated_at INTEGER NOT NULL,
    version INTEGER NOT NULL, data TEXT, PRIMARY KEY (entity, id))`,
  `CREATE INDEX IF NOT EXISTS sync_records_version_idx ON sync_records (version)`,
  `CREATE TABLE IF NOT EXISTS sync_staging (
    upload_id TEXT NOT NULL, entity TEXT NOT NULL, id TEXT NOT NULL, updated_at INTEGER NOT NULL,
    data TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (upload_id, entity, id))`,
  `CREATE TABLE IF NOT EXISTS pairing_codes (hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL, last_used_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
    permissions TEXT NOT NULL, require_approval INTEGER NOT NULL,
    created_at INTEGER NOT NULL, last_used_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS activity (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, agent_name TEXT NOT NULL, action TEXT NOT NULL,
    input TEXT NOT NULL, status TEXT NOT NULL, changes TEXT, error TEXT,
    request_id TEXT, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS activity_created_idx ON activity (created_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS activity_request_idx ON activity (agent_id, request_id)`,
  `CREATE TABLE IF NOT EXISTS undo_capture (seq INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, id TEXT NOT NULL, before TEXT)`,
];

export class Store {
  constructor(readonly db: Database) {}

  async migrate(): Promise<void> {
    await this.db.migrate();
    for (const statement of TABLES) await this.db.query(statement);
  }

  /** Raw query. Only valid inside a transaction or when no transaction is running. */
  sql(query: string, ...params: SqlValue[]): Promise<SqlValue[][]> {
    return this.db.queryInTransaction(query, params);
  }

  async meta(key: string): Promise<string | null> {
    const [row] = await this.sql("SELECT value FROM server_meta WHERE key = ?", key);
    return (row?.[0] as string | undefined) ?? null;
  }

  async setMeta(key: string, value: string | null): Promise<void> {
    if (value === null) await this.sql("DELETE FROM server_meta WHERE key = ?", key);
    else
      await this.sql(
        "INSERT INTO server_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        key,
        value,
      );
  }
}
