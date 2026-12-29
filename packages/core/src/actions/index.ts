import type { Database } from "../db/database";
import * as backup from "./backup";
import * as budgets from "./budgets";
import * as chat from "./chat";
import * as device from "./device";
import * as finance from "./finance";
import * as profile from "./profile";
import { ActionRunner, type AnyAction, type Runtime } from "./registry";
import * as reports from "./reports";

export * from "./backup";
export * from "./budgets";
export * from "./chat";
export * from "./device";
export * from "./finance";
export * from "./profile";
export * from "./registry";
export * from "./reports";
export * from "./undo";

export const actions: readonly AnyAction[] = [
  ...Object.values(profile),
  ...Object.values(finance),
  ...Object.values(budgets),
  ...Object.values(reports),
  ...Object.values(device),
  ...Object.values(backup),
  ...Object.values(chat),
];

export function createActionRunner(db: Database, runtime: Runtime): ActionRunner {
  return new ActionRunner(db, runtime, actions);
}
