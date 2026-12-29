import { getOverview, listEntries } from "@saporb/core";
import { router } from "expo-router";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  Eye,
  EyeOff,
  FileText,
  type LucideIcon,
  Plus,
  ScanLine,
  Search,
  Target,
  Timer,
} from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { localeFor } from "../../i18n";
import { greetingKey, initials } from "../../lib/locale";
import { useProfile, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Label, Screen, tap } from "../../ui/components";
import { IconButton, LegendDot, ProgressBar } from "../../ui/controls";
import { Money, useMoney } from "../../ui/Money";
import { BackupReminder } from "../backup/BackupReminder";
import { EntryRow } from "../finance/EntryRow";
import { useFinanceData } from "../finance/hooks";
import { wealthBreakdown } from "../finance/wealth";
import { openFocus } from "../growth/components";
import { growthTabs } from "../growth/helpers";
import { ApprovalNotice } from "../sync/SyncScreen";
import { ActiveTimer, BriefingCard, GrowthBento, LevelPill, TodayAgenda } from "./HomeGrowth";

export function HomeScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const profile = useProfile();
  const money = useMoney();
  const now = new Date();
  const date = new Intl.DateTimeFormat(localeFor(profile.language), {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(now);
  const finance = profile.modules.includes("finance");
  const growth = growthTabs(profile.modules).length > 0;

  return (
    <Screen>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={[styles.avatar, { backgroundColor: colors.accentIndigo }]}>
          <Text style={{ color: colors.avatarInk, fontSize: 13, fontWeight: "700" }}>
            {initials(profile.name)}
          </Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Label tone="secondary" size={11} numberOfLines={1}>
            {t(`home.${greetingKey(now.getHours())}`)} • {date}
          </Label>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Label size={15} weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>
              {profile.name}
            </Label>
            {growth && <LevelPill />}
          </View>
        </View>
        {finance && (
          <IconButton
            icon={money.hidden ? EyeOff : Eye}
            label={money.hidden ? t("finance.showBalances") : t("finance.hideBalances")}
            onPress={() => void money.toggleHidden()}
          />
        )}
        <IconButton icon={Search} label={t("search.title")} onPress={() => router.push("/search")} />
      </View>
      <BackupReminder />
      <ApprovalNotice />
      {profile.modules.includes("planning") && <ActiveTimer />}
      {finance ? (
        <FinanceHome />
      ) : growth ? (
        <>
          <QuickActions />
          <HomeModules />
        </>
      ) : (
        <Card>
          <Label tone="secondary">{t("home.noModules")}</Label>
        </Card>
      )}
    </Screen>
  );
}

function FinanceHome() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const data = useFinanceData();
  const overview = useQuery(getOverview, {});
  const recent = useQuery(listEntries, { limit: 5 });
  const [mode, setMode] = useState<"worth" | "month">("worth");

  const income = overview?.forecast.monthlyIncome ?? 0;
  const expense = overview?.forecast.monthlyExpense ?? 0;
  const runway = overview?.forecast.runwayDays;
  const budget = overview?.activeBudget;

  const wealth = wealthBreakdown(data.accounts);
  const groups = [
    { key: "investments" as const, color: colors.accentLime },
    { key: "savings" as const, color: colors.accentIndigo },
    { key: "cash" as const, color: colors.accentMint },
    { key: "lent" as const, color: colors.accentCoral },
  ].filter((group) => wealth[group.key] > 0);
  const total = groups.reduce((sum, group) => sum + wealth[group.key], 0);
  const segments = groups.map((group) => ({
    key: group.key as string,
    label: `${t(`wealth.short.${group.key}`)} ${Math.round((wealth[group.key] / total) * 100)}%`,
    value: wealth[group.key],
    color: group.color,
  }));

  const bars =
    mode === "worth"
      ? segments
      : [
          {
            key: "in",
            label: `${t("home.in")}: ${money.masked(income)}`,
            value: income,
            color: colors.accentMint,
          },
          {
            key: "out",
            label: `${t("home.out")}: ${money.masked(expense)}`,
            value: expense,
            color: colors.accentCoral,
          },
        ];

  return (
    <>
      <Card style={{ borderRadius: 22 }}>
        <View style={styles.between}>
          <Label tone="secondary" size={12} weight="500" style={{ flex: 1 }} numberOfLines={1}>
            {mode === "worth" ? t("home.netWorth") : t("home.monthFlow")}
          </Label>
          <View style={[styles.toggle, { backgroundColor: colors.bgApp, borderColor: colors.borderSubtle }]}>
            {(["worth", "month"] as const).map((item) => (
              <Pressable
                key={item}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === item }}
                onPress={() => setMode(item)}
                style={[styles.toggleItem, mode === item && { backgroundColor: colors.bgPill }]}
              >
                <Label
                  size={10}
                  weight={mode === item ? "700" : "500"}
                  tone={mode === item ? "primary" : "secondary"}
                >
                  {item === "worth" ? t("home.worthShort") : t("home.monthShort")}
                </Label>
              </Pressable>
            ))}
          </View>
        </View>
        <View style={styles.between}>
          <Pressable
            accessibilityRole="button"
            accessibilityHint={t("wealth.title")}
            style={{ flex: 1 }}
            onPress={() => router.push("/wealth")}
          >
            <Money amount={mode === "worth" ? (overview?.netWorth ?? 0) : income - expense} size={28} />
          </Pressable>
          {runway != null && (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.navigate({ pathname: "/finance", params: { tab: "summary", at: String(Date.now()) } })
              }
              style={[styles.badge, { backgroundColor: colors.accentMintDark }]}
            >
              <Label size={10} weight="700" style={{ color: colors.accentMint }}>
                {t("finance.runway", { days: t("finance.days", { count: runway }) })}
              </Label>
            </Pressable>
          )}
        </View>
        {bars.some((bar) => bar.value > 0) && (
          <>
            <View style={{ flexDirection: "row", gap: 4, height: 8 }}>
              {bars
                .filter((bar) => bar.value > 0)
                .map((bar) => (
                  <View
                    key={bar.key}
                    style={{ flex: bar.value, minWidth: 8, borderRadius: 4, backgroundColor: bar.color }}
                  />
                ))}
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 6 }}>
              {bars.map((bar) => (
                <LegendDot key={bar.key} color={bar.color} text={bar.label} />
              ))}
            </View>
          </>
        )}
      </Card>

      <QuickActions />
      <HomeModules />

      {budget && (
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            router.navigate({ pathname: "/finance", params: { tab: "budgets", at: String(Date.now()) } })
          }
        >
          <Card>
            <View style={styles.between}>
              <Label weight="700" style={{ flex: 1 }} numberOfLines={1}>
                {budget.name}
              </Label>
              <Label tone="secondary" size={12}>
                {money.masked(expense)} / {money.masked(budget.monthlyLimit)}
              </Label>
            </View>
            <ProgressBar
              value={expense / budget.monthlyLimit}
              color={expense > budget.monthlyLimit ? colors.accentCoral : colors.accentLime}
            />
          </Card>
        </Pressable>
      )}

      <View style={styles.between}>
        <Label size={15} weight="700">
          {t("finance.recent")}
        </Label>
        <Pressable
          accessibilityRole="button"
          hitSlop={10}
          onPress={() =>
            router.navigate({ pathname: "/finance", params: { tab: "cashflow", at: String(Date.now()) } })
          }
        >
          <Label tone="accent" size={12} weight="600">
            {t("home.seeAll")}
          </Label>
        </Pressable>
      </View>
      {recent?.length === 0 && (
        <Card>
          <Label tone="secondary">{t("home.empty")}</Label>
        </Card>
      )}
      <View style={{ gap: 10 }}>
        {recent?.map((entry) => (
          <EntryRow key={entry.id} entry={entry} data={data} />
        ))}
      </View>
    </>
  );
}

function HomeModules() {
  const { modules } = useProfile();
  return (
    <>
      <BriefingCard />
      {modules.includes("planning") && <TodayAgenda />}
      {(modules.includes("learning") || modules.includes("notes")) && <GrowthBento />}
    </>
  );
}

function QuickActions() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { modules } = useProfile();
  const finance = modules.includes("finance");
  const actions: { icon: LucideIcon; label: string; onPress: () => void }[] = [];
  if (finance) {
    actions.push(
      { icon: Plus, label: t("home.log"), onPress: () => router.push("/transaction") },
      {
        icon: ScanLine,
        label: t("home.scan"),
        onPress: () => router.navigate({ pathname: "/assistant", params: { scan: String(Date.now()) } }),
      },
    );
  }
  if (modules.includes("planning")) {
    actions.push({ icon: Timer, label: t("home.focus"), onPress: () => openFocus() });
  }
  if (modules.includes("notes")) {
    actions.push({ icon: FileText, label: t("home.notes"), onPress: () => router.push("/note") });
  }
  if (finance) {
    const extra = [
      {
        icon: ArrowDownLeft,
        label: t("entryKinds.income"),
        onPress: () => router.push({ pathname: "/transaction", params: { kind: "income" } }),
      },
      {
        icon: ArrowLeftRight,
        label: t("entryKinds.transfer"),
        onPress: () => router.push({ pathname: "/transaction", params: { kind: "transfer" } }),
      },
      {
        icon: Target,
        label: t("finance.tabs.budgets"),
        onPress: () =>
          router.navigate({ pathname: "/finance", params: { tab: "budgets", at: String(Date.now()) } }),
      },
    ];
    actions.push(...extra.slice(0, 4 - actions.length));
  }
  if (!actions.length) return null;
  return (
    <View style={styles.between}>
      {actions.map(({ icon: Icon, label, onPress }) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          onPress={() => {
            tap();
            onPress();
          }}
          style={({ pressed }) => ({ alignItems: "center", gap: 5, opacity: pressed ? 0.7 : 1 })}
        >
          <View style={[styles.tile, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}>
            <Icon size={20} color={colors.textPrimary} />
          </View>
          <Label tone="secondary" size={11} weight="500">
            {label}
          </Label>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  toggle: { flexDirection: "row", gap: 2, padding: 3, borderRadius: 999, borderWidth: 1 },
  toggleItem: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  tile: {
    width: 56,
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
