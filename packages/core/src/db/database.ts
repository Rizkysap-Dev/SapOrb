import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import { migrations } from "./migrations.generated";
import * as schema from "./schema";

export type SqlValue = string | number | null | Uint8Array;

/** Minimal SQLite connection that each platform implements. */
export interface SqlDriver {
  /** Runs a statement and returns its rows as arrays of column values. */
  query(sql: string, params: SqlValue[]): Promise<SqlValue[][]>;
  /** Replaces BEGIN and COMMIT on platforms that manage transactions themselves. */
  transaction?<T>(work: () => Promise<T>): Promise<T>;
}

export type Schema = typeof schema;
export type Orm = SqliteRemoteDatabase<Schema>;
export type Transaction = Parameters<Parameters<Orm["transaction"]>[0]>[0];

export class Database {
  readonly orm: Orm;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly driver: SqlDriver) {
    this.orm = drizzle<Schema>(
      async (sql, params, method) => {
        const rows = await driver.query(sql, params as SqlValue[]);
        if (method === "get") return { rows: rows[0] as SqlValue[] };
        return { rows };
      },
      { schema },
    );
  }

  async migrate(): Promise<void> {
    await this.driver.query("PRAGMA foreign_keys = ON", []);
    await this.driver.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
      [],
    );
    const applied = new Set(
      (await this.driver.query("SELECT tag FROM schema_migrations", [])).map((r) => r[0]),
    );
    for (const migration of migrations) {
      if (applied.has(migration.tag)) continue;
      if (this.driver.transaction) {
        await this.driver.transaction(async () => {
          for (const statement of migration.statements) await this.driver.query(statement, []);
          await this.driver.query("INSERT INTO schema_migrations (tag, applied_at) VALUES (?, ?)", [
            migration.tag,
            Date.now(),
          ]);
        });
        continue;
      }
      await this.driver.query("BEGIN", []);
      try {
        for (const statement of migration.statements) await this.driver.query(statement, []);
        await this.driver.query("INSERT INTO schema_migrations (tag, applied_at) VALUES (?, ?)", [
          migration.tag,
          Date.now(),
        ]);
        await this.driver.query("COMMIT", []);
      } catch (error) {
        await this.driver.query("ROLLBACK", []);
        throw error;
      }
    }
  }

  /** Runs transactions one at a time on the shared connection. */
  transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
    const custom = this.driver.transaction?.bind(this.driver);
    if (custom) return this.enqueue(() => custom(() => work(this.orm as unknown as Transaction)));
    return this.enqueue(() => this.orm.transaction(work));
  }

  /** Runs a raw statement after any pending transaction has finished. */
  query(sql: string, params: SqlValue[] = []): Promise<SqlValue[][]> {
    return this.enqueue(() => this.driver.query(sql, params));
  }

  /** Runs a raw statement inside a transaction that is already running. */
  queryInTransaction(sql: string, params: SqlValue[] = []): Promise<SqlValue[][]> {
    return this.driver.query(sql, params);
  }

  /** Runs a read after any pending transaction has finished. */
  read<T>(work: (orm: Orm) => Promise<T>): Promise<T> {
    return this.enqueue(() => work(this.orm));
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }
}
