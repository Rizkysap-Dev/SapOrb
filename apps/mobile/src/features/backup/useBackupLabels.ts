import { ENTRY_KINDS } from "@saporb/contracts";
import {
  BackupError,
  CSV_COLUMNS,
  type CsvLabels,
  DEFAULT_CATEGORIES,
  type PrototypeLabels,
} from "@saporb/core";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FileTooLargeError } from "../../data/files";
import { useCategoryName } from "../finance/hooks";

export function useBackupError() {
  const { t } = useTranslation();
  return useCallback(
    (error: unknown) => {
      if (error instanceof BackupError) return t(`backup.errors.${error.code}`);
      if (error instanceof FileTooLargeError) return t("backup.errors.too_large");
      return t("common.error");
    },
    [t],
  );
}

export function useBackupLabels() {
  const { t } = useTranslation();
  const categoryName = useCategoryName();
  return useMemo(() => {
    const prototype: PrototypeLabels = {
      monthlyVault: t("backup.vaults.monthly"),
      yearlyVault: t("backup.vaults.yearly"),
      permanentVault: t("backup.vaults.permanent"),
      unknownAccount: t("backup.unknownAccount"),
      budget: t("finance.newBudget"),
    };
    const csv: CsvLabels = {
      columns: Object.fromEntries(
        CSV_COLUMNS.map((column) => [column, t(`backup.csv.${column}`)]),
      ) as CsvLabels["columns"],
      kinds: Object.fromEntries(
        ENTRY_KINDS.map((kind) => [kind, t(`entryKinds.${kind}`)]),
      ) as CsvLabels["kinds"],
      categories: Object.fromEntries(
        DEFAULT_CATEGORIES.map(({ key }) => [key, categoryName({ key, name: null })]),
      ),
    };
    return { prototype, csv };
  }, [t, categoryName]);
}
