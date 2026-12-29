import { Database as BunDatabase } from "bun:sqlite";
import { createActionRunner } from "../src/actions";
import { Database, type SqlDriver, type SqlValue } from "../src/db/database";

export function createMemoryDriver(): SqlDriver {
  const db = new BunDatabase(":memory:");
  return {
    async query(sql, params) {
      return db.query(sql).values(...(params as (string | number | null)[])) as SqlValue[][];
    },
  };
}

export async function createTestApp() {
  const db = new Database(createMemoryDriver());
  await db.migrate();
  let counter = 0;
  let clock = 1_700_000_000_000;
  const runner = createActionRunner(db, {
    now: () => ++clock,
    newId: () => `id-${++counter}`,
  });
  return { db, runner };
}
