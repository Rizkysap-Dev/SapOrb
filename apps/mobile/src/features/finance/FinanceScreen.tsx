import type { EntryKind } from "@saporb/contracts";
import {
  activateBudget,
  CHART_PERIODS,
  type ChartPeriod,
  getOverview,
  getSpendingChart,
  listBudgets,
  listEntries,
  restoreWallet,
} from "@saporb/core";
import { router } from "expo-router";
import {
  ArchiveRestore,
  ChevronRight,
  Ellipsis,
  Eye,
  EyeOff,
  Inbox,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Tags,
  Target,
} from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { spacing } from "../../theme/tokens";
import { Button, Card, Chip, Label, tap } from "../../ui/components";
import { EmptyState, IconButton, ProgressBar, SubTabs } from "../../ui/controls";
import { Money, useMoney } from "../../ui/Money";
import { ForecastCard, SpendingChart } from "./Charts";
import { EntryRow } from "./EntryRow";
import { type FinanceData, useCategoryName, useFinanceData, useSubmit } from "./hooks";

export type FinanceTab = "summary" | "cashflow" | "budgets";

export function FinanceScreen({ initialTab, request }: { initialTab?: FinanceTab; request?: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const money = useMoney();
  const data = useFinanceData();
  const [tab, setTab] = useState<FinanceTab>(initialTab ?? "summary");
  const [seen, setSeen] = useState(request);
  if (request !== seen) {
    setSeen(request);
    if (initialTab) setTab(initialTab);
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bgApp, paddingTop: insets.top + 8 }}>
      <View style={styles.header}>
        <Label size={24} weight="700" style={{ flex: 1 }}>
          {t("finance.title")}
        </Label>
        {tab === "summary" && (
          <IconButton
            icon={money.hidden ? EyeOff : Eye}
            label={money.hidden ? t("finance.showBalances") : t("finance.hideBalances")}
            onPress={() => void money.toggleHidden()}
          />
        )}
        {tab === "budgets" ? (
          <IconButton icon={Plus} label={t("finance.newBudget")} onPress={() => router.push("/budget")} />
        ) : (
          <IconButton
            icon={Plus}
            accent={tab === "cashflow"}
            label={t("finance.logTransaction")}
            onPress={() => router.push("/transaction")}
          />
        )}
      </View>
      <View style={{ paddingHorizontal: spacing.screen, paddingBottom: 12 }}>
        <SubTabs
          value={tab}
          onChange={setTab}
          options={(["summary", "cashflow", "budgets"] as const).map((value) => ({
            value,
            label: t(`finance.tabs.${value}`),
          }))}
        />
      </View>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: spacing.screen,
          paddingBottom: insets.bottom + 110,
          gap: 14,
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {tab === "summary" && <SummaryTab data={data} />}
        {tab === "cashflow" && <CashflowTab data={data} />}
        {tab === "budgets" && <BudgetsTab data={data} />}
      </ScrollView>
    </View>
  );
}

function SummaryTab({ data }: { data: FinanceData }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const { run } = useApp();
  const { width } = useWindowDimensions();
  const [period, setPeriod] = useState<ChartPeriod>("month");
  const overview = useQuery(getOverview, {});
  const chart = useQuery(getSpendingChart, { period });
  const palette = [colors.accentIndigo, colors.accentMint, colors.accentLime, colors.accentCoral];
  const cardWidth = Math.max(112, (width - 56) / 3);
  const runway = overview?.forecast.runwayDays;
  const otherAccounts = data.accounts.filter((account) => account.kind !== "wallet" && !account.archived);

  return (
    <>
      <View style={styles.between}>
        <View style={{ flex: 1, gap: 2 }}>
          <Label tone="secondary" size={11} weight="500" numberOfLines={1}>
            {t("home.liquid")}
            {runway != null
              ? ` • ${t("finance.runway", { days: t("finance.days", { count: runway }) })}`
              : ""}
          </Label>
          <Money
            amount={overview?.liquid ?? 0}
            size={25}
            color={colors.accentMint}
            minorColor={colors.mintMuted}
          />
        </View>
        <View style={{ flexDirection: "row", gap: 5 }}>
          {CHART_PERIODS.map((item) => {
            const selected = item === period;
            return (
              <Pressable
                key={item}
                accessibilityRole="button"
                accessibilityLabel={t(`finance.chart.${item}`)}
                accessibilityState={{ selected }}
                hitSlop={4}
                onPress={() => {
                  tap();
                  setPeriod(item);
                }}
                style={[
                  styles.period,
                  {
                    backgroundColor: selected ? colors.accentMint : colors.bgCard,
                    borderColor: selected ? colors.accentMint : colors.borderSubtle,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    color: selected ? colors.textOnMint : colors.textSecondary,
                  }}
                >
                  {t(`finance.period.${item}`)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -spacing.screen }}
        contentContainerStyle={{ paddingHorizontal: spacing.screen, gap: 8 }}
      >
        {data.wallets.map((wallet, i) => (
          <Pressable
            key={wallet.id}
            accessibilityRole="button"
            onPress={() => {
              tap();
              router.push({ pathname: "/wallet", params: { id: wallet.id } });
            }}
            style={[
              styles.wallet,
              { width: cardWidth, backgroundColor: colors.bgCard, borderColor: colors.borderSubtle },
            ]}
          >
            <View style={styles.between}>
              <View
                style={{
                  width: 14,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor:
                    wallet.subtype === "credit_card" ? colors.accentCoral : palette[i % palette.length],
                }}
              />
              <Ellipsis size={13} color={colors.textMuted} />
            </View>
            <Label tone="secondary" size={11} weight="500" numberOfLines={1}>
              {wallet.name}
            </Label>
            <Label
              size={13}
              weight="700"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {money.compact(wallet.balance)}
            </Label>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("finance.addWallet")}
          onPress={() => {
            tap();
            router.push("/wallet");
          }}
          style={[styles.addWallet, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}
        >
          <Plus size={16} color={colors.accentLimeInk} />
          <Label tone="secondary" size={11} weight="500">
            {t("finance.wallet")}
          </Label>
        </Pressable>
      </ScrollView>

      {chart && <SpendingChart buckets={chart} period={period} />}
      {overview && <ForecastCard forecast={overview.forecast} />}

      {otherAccounts.length > 0 && (
        <Card>
          <Label weight="700">{t("finance.otherAccounts")}</Label>
          {otherAccounts.map((account) => (
            <View key={account.id} style={styles.between}>
              <View style={{ flex: 1, gap: 2 }}>
                <Label weight="600" numberOfLines={1}>
                  {account.name}
                </Label>
                <Label tone="secondary" size={11}>
                  {t(`accountKinds.${account.kind}`)}
                </Label>
              </View>
              <Label weight="600" style={{ fontVariant: ["tabular-nums"] }}>
                {money.masked(account.balance)}
              </Label>
            </View>
          ))}
        </Card>
      )}

      <Pressable accessibilityRole="button" onPress={() => router.push("/categories")}>
        <Card style={styles.link}>
          <Tags size={18} color={colors.accentLimeInk} />
          <Label weight="600" style={{ flex: 1 }}>
            {t("finance.categories")}
          </Label>
          <ChevronRight size={16} color={colors.textMuted} />
        </Card>
      </Pressable>

      {data.archivedWallets.length > 0 && (
        <View style={{ gap: 8 }}>
          <Label tone="secondary" size={12} weight="600">
            {t("finance.archived")}
          </Label>
          {data.archivedWallets.map((wallet) => (
            <Card key={wallet.id} style={styles.link}>
              <Label tone="secondary" style={{ flex: 1 }}>
                {wallet.name}
              </Label>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("finance.restoreWallet", { name: wallet.name })}
                hitSlop={8}
                onPress={() => void run(restoreWallet, { id: wallet.id })}
              >
                <ArchiveRestore size={18} color={colors.accentLimeInk} />
              </Pressable>
            </Card>
          ))}
        </View>
      )}
    </>
  );
}

const FILTERS: (EntryKind | "all")[] = ["all", "expense", "income", "transfer", "adjustment"];

function CashflowTab({ data }: { data: FinanceData }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<EntryKind | "all">("all");
  const [limit, setLimit] = useState(50);
  const entries = useQuery(listEntries, {
    limit,
    ...(filter === "all" ? {} : { kind: filter }),
    ...(search.trim() ? { search: search.trim() } : {}),
  });

  const monthFormat = new Intl.DateTimeFormat(money.locale, { month: "long", year: "numeric" });
  const groups: { title: string; items: NonNullable<typeof entries> }[] = [];
  for (const entry of entries ?? []) {
    const title = monthFormat.format(entry.occurredAt);
    const last = groups[groups.length - 1];
    if (last?.title === title) last.items.push(entry);
    else groups.push({ title, items: [entry] });
  }

  return (
    <>
      <View style={[styles.search, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}>
        <Search size={16} color={colors.textSecondary} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={t("finance.search")}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t("finance.search")}
          maxLength={100}
          style={{ flex: 1, color: colors.textPrimary, fontSize: 13, paddingVertical: 10 }}
        />
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -spacing.screen }}
        contentContainerStyle={{ paddingHorizontal: spacing.screen, gap: 6 }}
      >
        {FILTERS.map((item) => (
          <Chip
            key={item}
            label={item === "all" ? t("finance.all") : t(`entryKinds.${item}`)}
            selected={filter === item}
            onPress={() => setFilter(item)}
          />
        ))}
      </ScrollView>
      {entries?.length === 0 && (
        <EmptyState
          icon={Inbox}
          title={t("finance.noEntries")}
          action={<Button title={t("finance.logTransaction")} onPress={() => router.push("/transaction")} />}
        />
      )}
      {groups.map((group) => (
        <View key={group.title} style={{ gap: 10 }}>
          <Label tone="secondary" size={13} weight="700">
            {group.title}
          </Label>
          {group.items.map((entry) => (
            <EntryRow key={entry.id} entry={entry} data={data} />
          ))}
        </View>
      ))}
      {entries && entries.length === limit && limit < 500 && (
        <Button
          variant="secondary"
          title={t("finance.loadMore")}
          onPress={() => setLimit(Math.min(500, limit + 50))}
        />
      )}
    </>
  );
}

function BudgetsTab({ data }: { data: FinanceData }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const { run } = useApp();
  const categoryName = useCategoryName();
  const { error, submit } = useSubmit();
  const overview = useQuery(getOverview, {});
  const budgets = useQuery(listBudgets, {});
  if (!overview || !budgets) return null;

  const active = overview.activeBudget;
  const spent = overview.forecast.monthlyExpense;
  const over = active ? spent > active.monthlyLimit : false;

  return (
    <>
      {active ? (
        <Card
          style={{ borderColor: over ? `${colors.accentCoral}73` : `${colors.accentLimeInk}59`, gap: 14 }}
        >
          <View style={styles.between}>
            <Label size={16} weight="700" style={{ flex: 1 }} numberOfLines={1}>
              {active.name}
            </Label>
            <Label size={16} weight="700">
              {money.masked(active.monthlyLimit)}
            </Label>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("finance.editBudget")}
              hitSlop={10}
              onPress={() => router.push({ pathname: "/budget", params: { id: active.id } })}
            >
              <Pencil size={15} color={colors.textSecondary} />
            </Pressable>
          </View>
          <ProgressBar
            value={spent / active.monthlyLimit}
            color={over ? colors.accentCoral : colors.accentLime}
            height={14}
          />
          <View style={styles.between}>
            <View style={{ gap: 2 }}>
              <Label tone="secondary" size={11}>
                {t("finance.spent")}
              </Label>
              <Label weight="700">{money.masked(spent)}</Label>
            </View>
            <View style={{ gap: 2, alignItems: "flex-end" }}>
              <Label tone="secondary" size={11}>
                {t("finance.remaining")}
              </Label>
              <Label weight="700" style={{ color: over ? colors.accentCoral : colors.accentMint }}>
                {over ? t("finance.overBudget") : money.masked(active.monthlyLimit - spent)}
              </Label>
            </View>
          </View>
        </Card>
      ) : (
        <Card>
          <EmptyState
            icon={Target}
            title={t("finance.noBudget")}
            body={t("finance.noBudgetBody")}
            action={<Button title={t("finance.newBudget")} onPress={() => router.push("/budget")} />}
          />
        </Card>
      )}

      {budgets.budgets.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {budgets.budgets.map((budget) => (
            <Chip
              key={budget.id}
              label={budget.name}
              selected={budget.active}
              onPress={() => void submit(() => run(activateBudget, { id: budget.id }))}
            />
          ))}
        </ScrollView>
      )}
      {error && <Label tone="danger">{error}</Label>}

      <View style={[styles.between, { marginTop: 8 }]}>
        <Label weight="700">{t("finance.categoryLimits")}</Label>
        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => router.push("/limits")}>
          <Label tone="accent" size={12} weight="600">
            {t("common.edit")}
          </Label>
        </Pressable>
      </View>
      {overview.limits.length === 0 ? (
        <Pressable accessibilityRole="button" onPress={() => router.push("/limits")}>
          <Card style={styles.link}>
            <SlidersHorizontal size={18} color={colors.accentLimeInk} />
            <View style={{ flex: 1, gap: 2 }}>
              <Label size={13} weight="700">
                {t("finance.noLimits")}
              </Label>
              <Label tone="secondary" size={11}>
                {t("finance.noLimitsBody")}
              </Label>
            </View>
            <ChevronRight size={16} color={colors.textMuted} />
          </Card>
        </Pressable>
      ) : (
        overview.limits.map((limit) => {
          const ratio = limit.spent / limit.monthlyLimit;
          const color = ratio > 1 ? colors.accentCoral : ratio > 0.8 ? "#F59E0B" : colors.accentMint;
          return (
            <Card key={limit.id} style={{ padding: 14, borderRadius: 18, gap: 8 }}>
              <View style={styles.between}>
                <Label weight="700" style={{ flex: 1 }} numberOfLines={1}>
                  {categoryName(data.categoryById.get(limit.categoryId))}
                </Label>
                <Label
                  size={12}
                  tone={ratio > 1 ? "danger" : "secondary"}
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {money.masked(limit.spent)} / {money.masked(limit.monthlyLimit)}
                </Label>
              </View>
              <ProgressBar value={ratio} color={color} />
            </Card>
          );
        })
      )}

      {overview.spending.length > 0 && (
        <>
          <Label weight="700" style={{ marginTop: 8 }}>
            {t("finance.spendingByCategory")}
          </Label>
          <Card>
            {overview.spending.map((item) => (
              <View key={item.categoryId ?? "none"} style={{ gap: 6 }}>
                <View style={styles.between}>
                  <Label size={13} style={{ flex: 1 }} numberOfLines={1}>
                    {categoryName(item.categoryId ? data.categoryById.get(item.categoryId) : undefined)}
                  </Label>
                  <Label size={13} weight="600">
                    {money.masked(item.amount)}
                  </Label>
                </View>
                <ProgressBar
                  value={item.amount / Math.max(1, overview.spending[0]?.amount ?? 1)}
                  color={colors.accentIndigo}
                  height={6}
                />
              </View>
            ))}
          </Card>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: spacing.screen,
    paddingBottom: 14,
  },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  period: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  wallet: { padding: 12, gap: 6, borderRadius: 16, borderWidth: 1 },
  addWallet: {
    width: 82,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  link: { flexDirection: "row", alignItems: "center", padding: 14, borderRadius: 18 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
});
