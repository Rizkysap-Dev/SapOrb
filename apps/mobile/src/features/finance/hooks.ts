import type { Category } from "@saporb/contracts";
import { ActionError, listAccounts, listCategories } from "@saporb/core";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import en from "../../i18n/locales/en.json";
import { useQuery } from "../../state/AppProvider";

type CategoryKey = keyof typeof en.categories;

export function useCategoryName() {
  const { t } = useTranslation();
  return useCallback(
    (category: Pick<Category, "key" | "name"> | undefined) => {
      if (!category) return t("finance.uncategorized");
      if (category.name) return category.name;
      if (category.key && category.key in en.categories)
        return t(`categories.${category.key as CategoryKey}`);
      return t("finance.uncategorized");
    },
    [t],
  );
}

export function useFinanceData() {
  const accounts = useQuery(listAccounts, { includeArchived: true });
  const categories = useQuery(listCategories, { includeDeleted: true });
  return useMemo(() => {
    const allAccounts = accounts ?? [];
    const allCategories = categories ?? [];
    return {
      ready: accounts !== null && categories !== null,
      accounts: allAccounts,
      wallets: allAccounts.filter((account) => account.kind === "wallet" && !account.archived),
      archivedWallets: allAccounts.filter((account) => account.kind === "wallet" && account.archived),
      accountById: new Map(allAccounts.map((account) => [account.id, account])),
      categories: allCategories.filter((category) => category.deletedAt === null),
      categoryById: new Map(allCategories.map((category) => [category.id, category])),
    };
  }, [accounts, categories]);
}

export type FinanceData = ReturnType<typeof useFinanceData>;

/** Runs a save operation and tracks its loading and error state. */
export function useSubmit() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = useCallback(
    async (task: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await task();
        return true;
      } catch (cause) {
        setError(
          cause instanceof ActionError && cause.code === "conflict"
            ? t("finance.conflict")
            : t("common.error"),
        );
        return false;
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  return { busy, error, submit };
}
