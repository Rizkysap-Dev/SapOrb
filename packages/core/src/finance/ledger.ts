import type { Account, EntryKind, LedgerEntry } from "@saporb/contracts";

type Movement = Pick<LedgerEntry, "fromAccountId" | "toAccountId" | "amount" | "deletedAt">;

export function computeBalances(entries: readonly Movement[]): Map<string, number> {
  const balances = new Map<string, number>();
  const add = (id: string, delta: number) => balances.set(id, (balances.get(id) ?? 0) + delta);
  for (const entry of entries) {
    if (entry.deletedAt !== null) continue;
    if (entry.fromAccountId) add(entry.fromAccountId, -entry.amount);
    if (entry.toAccountId) add(entry.toAccountId, entry.amount);
  }
  return balances;
}

export interface FinanceSummary {
  netWorth: number;
  liquid: number;
}

/**
 * Liabilities such as credit cards and borrowed money carry negative balances,
 * so net worth is the sum of every account balance.
 */
export function summarize(
  accounts: readonly Pick<Account, "id" | "kind" | "subtype">[],
  balances: ReadonlyMap<string, number>,
): FinanceSummary {
  let netWorth = 0;
  let liquid = 0;
  for (const account of accounts) {
    const balance = balances.get(account.id) ?? 0;
    netWorth += balance;
    if (account.kind === "wallet" && account.subtype !== "credit_card") liquid += balance;
  }
  return { netWorth, liquid };
}

export function validateMovement(
  kind: EntryKind,
  fromAccountId: string | null,
  toAccountId: string | null,
): string | null {
  switch (kind) {
    case "income":
      return !fromAccountId && toAccountId ? null : "Income needs only a destination account";
    case "expense":
      return fromAccountId && !toAccountId ? null : "An expense needs only a source account";
    case "transfer":
      if (!fromAccountId || !toAccountId) return "A transfer needs a source and a destination account";
      return fromAccountId === toAccountId ? "A transfer needs two different accounts" : null;
    case "adjustment":
      return Boolean(fromAccountId) !== Boolean(toAccountId)
        ? null
        : "An adjustment needs exactly one account";
  }
}
