import type { LedgerEntry } from "@saporb/contracts";
import { router } from "expo-router";
import { ArrowLeftRight, SlidersHorizontal } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "../../theme/ThemeProvider";
import { Label, tap } from "../../ui/components";
import { useMoney } from "../../ui/Money";
import { type FinanceData, useCategoryName } from "./hooks";
import { categoryIcon } from "./icons";

export function EntryRow({ entry, data }: { entry: LedgerEntry; data: FinanceData }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const categoryName = useCategoryName();

  const category = entry.categoryId ? data.categoryById.get(entry.categoryId) : undefined;
  const from = entry.fromAccountId ? data.accountById.get(entry.fromAccountId)?.name : undefined;
  const to = entry.toAccountId ? data.accountById.get(entry.toAccountId)?.name : undefined;

  const Icon =
    entry.kind === "transfer"
      ? ArrowLeftRight
      : entry.kind === "adjustment"
        ? SlidersHorizontal
        : categoryIcon(category?.icon);
  const iconColor =
    entry.kind === "income"
      ? colors.accentMint
      : entry.kind === "transfer"
        ? colors.accentIndigo
        : colors.textPrimary;

  const kindLabel = t(`entryKinds.${entry.kind}`);
  const subtitle = entry.kind === "income" || entry.kind === "expense" ? categoryName(category) : kindLabel;
  const title = entry.merchant || entry.note || subtitle;
  const where = entry.kind === "transfer" ? `${from ?? "?"} → ${to ?? "?"}` : (from ?? to ?? "");
  const date = new Intl.DateTimeFormat(money.locale, { day: "numeric", month: "short" }).format(
    entry.occurredAt,
  );
  const sign = entry.kind === "transfer" ? "" : entry.toAccountId ? "+" : "-";

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        router.push({ pathname: "/transaction", params: { id: entry.id } });
      }}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <View
        style={[styles.icon, { backgroundColor: colors.bgCardElevated, borderColor: colors.borderSubtle }]}
      >
        <Icon size={17} color={iconColor} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Label weight="600" numberOfLines={1}>
          {title}
        </Label>
        <Label tone="secondary" size={11} numberOfLines={1}>
          {date} • {where}
        </Label>
      </View>
      <View style={{ alignItems: "flex-end", gap: 2, maxWidth: "45%" }}>
        <Label
          weight="600"
          numberOfLines={1}
          style={{
            fontVariant: ["tabular-nums"],
            color: entry.kind === "income" ? colors.accentMint : colors.textPrimary,
          }}
        >
          {sign}
          {money.format(entry.amount)}
        </Label>
        <Label tone="secondary" size={11} weight="500" numberOfLines={1}>
          {subtitle}
        </Label>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
  },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
