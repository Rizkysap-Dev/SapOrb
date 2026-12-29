import type { Database } from "../db/database";
import * as assets from "./assets";
import * as backup from "./backup";
import * as bills from "./bills";
import * as budgets from "./budgets";
import * as chat from "./chat";
import * as device from "./device";
import * as finance from "./finance";
import * as goals from "./goals";
import * as growth from "./growth";
import * as learning from "./learning";
import * as memory from "./memory";
import * as notes from "./notes";
import * as planning from "./planning";
import * as profile from "./profile";
import { ActionRunner, type AnyAction, type Runtime } from "./registry";
import * as reports from "./reports";

export * from "./assets";
export * from "./backup";
export * from "./bills";
export * from "./budgets";
export * from "./chat";
export * from "./device";
export * from "./finance";
export * from "./goals";
export * from "./growth";
export * from "./learning";
export * from "./memory";
export * from "./notes";
export * from "./planning";
export * from "./profile";
export * from "./registry";
export * from "./reports";
export * from "./undo";

export const actions: readonly AnyAction[] = [
  ...Object.values(profile),
  ...Object.values(finance),
  ...Object.values(budgets),
  ...Object.values(reports),
  ...Object.values(assets),
  ...Object.values(bills),
  ...Object.values(goals),
  ...Object.values(growth),
  ...Object.values(learning),
  ...Object.values(notes),
  ...Object.values(planning),
  ...Object.values(memory),
  ...Object.values(device),
  ...Object.values(backup),
  ...Object.values(chat),
];

export function createActionRunner(db: Database, runtime: Runtime): ActionRunner {
  return new ActionRunner(db, runtime, actions);
}
