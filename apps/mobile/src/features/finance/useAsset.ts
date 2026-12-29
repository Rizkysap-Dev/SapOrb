import type { Account, DebtType, SweepPeriod } from "@saporb/contracts";
import { listDebts, listInvestments, listSavings, type Valuation } from "@saporb/core";
import { useEffect, useState } from "react";
import { useApp } from "../../state/AppProvider";

export interface Asset extends Account {
  balance: number;
  targetAmount?: number | null;
  deadline?: string | null;
  sweepToId?: string | null;
  sweepEvery?: SweepPeriod | null;
  basis?: number;
  gain?: number;
  roi?: number;
  history?: Valuation[];
  debtType?: DebtType;
  original?: number;
  paid?: number;
  note?: string;
}

/** Loads a vault, goal, investment, or debt. Undefined while loading and null when missing. */
export function useAsset(id: string, kind: Account["kind"] | undefined): Asset | null | undefined {
  const { run, revision } = useApp();
  const [asset, setAsset] = useState<Asset | null | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision triggers reloads.
  useEffect(() => {
    if (!kind) return;
    let active = true;
    const load = async (): Promise<Asset | null> => {
      if (kind === "investment") {
        const item = (await run(listInvestments, {})).investments.find((row) => row.id === id);
        return item ? { ...item, balance: item.value } : null;
      }
      if (kind === "debt") {
        const item = (await run(listDebts, {})).debts.find((row) => row.id === id);
        return item
          ? { ...item, balance: item.remaining, debtType: item.type, deadline: item.dueDate }
          : null;
      }
      const savings = await run(listSavings, {});
      return [...savings.vaults, ...savings.goals].find((row) => row.id === id) ?? null;
    };
    load().then(
      (found) => active && setAsset(found),
      (cause) => console.error(cause),
    );
    return () => {
      active = false;
    };
  }, [run, revision, id, kind]);
  return asset;
}
