import type { Database } from "../db/database";
import * as finance from "./finance";
import * as profile from "./profile";
import { ActionRunner, type AnyAction, type Runtime } from "./registry";

export * from "./finance";
export * from "./profile";
export * from "./registry";

export const actions: readonly AnyAction[] = [...Object.values(profile), ...Object.values(finance)];

export function createActionRunner(db: Database, runtime: Runtime): ActionRunner {
  return new ActionRunner(db, runtime, actions);
}
