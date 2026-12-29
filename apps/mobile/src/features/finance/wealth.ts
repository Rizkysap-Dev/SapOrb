import type { Account } from "@saporb/contracts";

export const WEALTH_GROUPS = ["cash", "savings", "investments", "lent", "borrowed", "credit"] as const;
export type WealthGroup = (typeof WEALTH_GROUPS)[number];

export function wealthGroup(account: Pick<Account, "kind" | "subtype">): WealthGroup {
  switch (account.kind) {
    case "wallet":
      return account.subtype === "credit_card" ? "credit" : "cash";
    case "vault":
    case "goal":
      return "savings";
    case "investment":
      return "investments";
    case "debt":
      return account.subtype === "lent" ? "lent" : "borrowed";
  }
}

export function wealthBreakdown(
  accounts: readonly (Pick<Account, "kind" | "subtype"> & { balance: number })[],
) {
  const totals = Object.fromEntries(WEALTH_GROUPS.map((group) => [group, 0])) as Record<WealthGroup, number>;
  for (const account of accounts) totals[wealthGroup(account)] += account.balance;
  return totals;
}
