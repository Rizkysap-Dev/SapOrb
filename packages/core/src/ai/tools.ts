import type { AppModule, AssistantSettings, Profile } from "@saporb/contracts";
import { z } from "zod";
import type { ActionRunner, AnyAction, Caller } from "../actions/registry";
import type { AiTool } from "./types";

export const actionToolName = (action: AnyAction) => action.name.replace(/\./g, "_");

const schemas = new Map<string, Record<string, unknown>>();

/** JSON Schema for an action's input, suitable for model tool definitions. */
export function actionSchema(action: AnyAction): Record<string, unknown> {
  let schema = schemas.get(action.name);
  if (!schema) {
    const { $schema: _, ...rest } = z.toJSONSchema(action.input, { io: "input", unrepresentable: "any" });
    schema = rest as Record<string, unknown>;
    schemas.set(action.name, schema);
  }
  return schema;
}

export function assistantCaller(profile: Profile, settings: AssistantSettings): Caller {
  return {
    actor: "assistant",
    assistant: true,
    can: (scope, access) => {
      if (scope === "profile") return access === "read";
      if (!profile.modules.includes(scope)) return false;
      const level = settings.permissions[scope] ?? "none";
      return level === "write" || (level === "read" && access === "read");
    },
  };
}

export function assistantActions(runner: ActionRunner, caller: Caller): Map<string, AnyAction> {
  return new Map(
    runner
      .list()
      .filter(
        (action) =>
          !action.localOnly &&
          (action.assistantOnly
            ? caller.assistant === true
            : action.scope !== "profile" && caller.can?.(action.scope, action.access)),
      )
      .map((action) => [actionToolName(action), action]),
  );
}

export function toTools(actions: Map<string, AnyAction>): AiTool[] {
  return [...actions].map(([name, action]) => ({
    name,
    description: action.description,
    parameters: actionSchema(action),
  }));
}

/** Modules that currently expose actions to the assistant. */
export function assistantModules(runner: ActionRunner): AppModule[] {
  const scopes = new Set<AppModule>();
  for (const action of runner.list()) {
    if (!action.localOnly && action.scope !== "profile") scopes.add(action.scope);
  }
  return [...scopes];
}

const CONFIRM = new Set([
  "finance.adjust_balance",
  "finance.set_category_limits",
  "finance.update_entry",
  "finance.write_off_debt",
  "finance.sell_investment",
  "finance.withdraw_savings",
  "finance.set_vault_sweep",
  "planning.plan_week",
  "planning.replace_templates",
  "planning.apply_template",
  "learning.create_learning_plan",
  "learning.add_modules",
  "goals.create_mission_plan",
  "goals.add_mission_steps",
]);

export function needsConfirmation(
  action: AnyAction,
  settings: AssistantSettings,
  writesSoFar: number,
): boolean {
  if (settings.confirmAll) return true;
  if (/delete|archive/.test(action.name) || CONFIRM.has(action.name)) return true;
  return writesSoFar >= 3;
}
