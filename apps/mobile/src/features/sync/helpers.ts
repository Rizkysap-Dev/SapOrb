import type { AgentActivity, AppModule } from "@saporb/contracts";

/** Modules that agents can be given access to. */
export const AGENT_MODULES: AppModule[] = ["finance", "planning", "learning", "goals", "notes"];

export function mcpConfig(url: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        saporb: {
          type: "http",
          url: `${url}/mcp`,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2,
  );
}

export function claudeCommand(url: string, token: string): string {
  return `claude mcp add --transport http saporb ${url}/mcp --header "Authorization: Bearer ${token}"`;
}

export function actionLabel(action: string, translate?: (key: string) => string | null): string {
  const name = action.split(".").pop() ?? action;
  const translated = translate?.(name);
  if (translated) return translated;
  const words = name.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const ID_KEYS = [
  "id",
  "accountId",
  "fromAccountId",
  "toAccountId",
  "categoryId",
  "subjectId",
  "missionId",
  "agendaItemId",
  "walletId",
];

/** IDs referenced by an activity's input. */
export function activityIds(activity: Pick<AgentActivity, "input">): string[] {
  if (!activity.input || typeof activity.input !== "object") return [];
  const input = activity.input as Record<string, unknown>;
  return ID_KEYS.map((key) => input[key]).filter(
    (value): value is string => typeof value === "string" && value.length > 0 && value.length <= 64,
  );
}

/** Summarizes the readable fields of an agent's request. */
export function describeActivity(
  activity: Pick<AgentActivity, "input">,
  lookup: (id: string) => string | undefined,
  money: (amount: number) => string,
): string {
  if (!activity.input || typeof activity.input !== "object") return "";
  const input = activity.input as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of ["name", "title", "topic", "merchant", "date"]) {
    if (typeof input[key] === "string" && input[key]) parts.push(input[key] as string);
  }
  for (const key of ["amount", "monthlyLimit", "openingBalance", "balance", "targetAmount", "value"]) {
    if (typeof input[key] === "number" && input[key] !== 0) parts.push(money(input[key] as number));
  }
  for (const key of ID_KEYS) {
    const value = input[key];
    const label = typeof value === "string" ? lookup(value) : undefined;
    if (label) parts.push(label);
  }
  for (const key of ["items", "modules", "steps"]) {
    const list = input[key];
    if (Array.isArray(list) && list.length) {
      const titles = list
        .map((item) => (item && typeof item === "object" ? (item as { title?: unknown }).title : null))
        .filter((title): title is string => typeof title === "string");
      parts.push(titles.slice(0, 5).join(", ") + (titles.length > 5 ? ` +${titles.length - 5}` : ""));
    }
  }
  if (typeof input.startTime === "string") {
    parts.push(typeof input.endTime === "string" ? `${input.startTime}–${input.endTime}` : input.startTime);
  }
  if (typeof input.note === "string" && input.note) parts.push(input.note);
  for (const key of ["content", "append"]) {
    const value = input[key];
    if (typeof value === "string" && value)
      parts.push(value.length > 120 ? `${value.slice(0, 119)}…` : value);
  }
  return parts.join(" • ");
}
