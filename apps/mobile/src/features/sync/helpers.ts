import type { AgentActivity } from "@saporb/contracts";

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

/** Summarizes the readable fields of an agent's request. */
export function describeActivity(
  activity: Pick<AgentActivity, "input">,
  lookup: (id: string) => string | undefined,
  money: (amount: number) => string,
): string {
  if (!activity.input || typeof activity.input !== "object") return "";
  const input = activity.input as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of ["name", "merchant"]) {
    if (typeof input[key] === "string" && input[key]) parts.push(input[key] as string);
  }
  for (const key of ["amount", "monthlyLimit", "openingBalance", "balance"]) {
    if (typeof input[key] === "number" && input[key] !== 0) parts.push(money(input[key] as number));
  }
  for (const key of ["id", "accountId", "fromAccountId", "toAccountId", "categoryId"]) {
    const value = input[key];
    const label = typeof value === "string" ? lookup(value) : undefined;
    if (label) parts.push(label);
  }
  if (typeof input.note === "string" && input.note) parts.push(input.note);
  return parts.join(" • ");
}
