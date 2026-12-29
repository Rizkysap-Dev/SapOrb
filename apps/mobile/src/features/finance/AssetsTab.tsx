import { INVESTMENT_TYPES, type InvestmentType } from "@saporb/contracts";
import { type ActionOutput, listInvestments, listSavings, setupVaults } from "@saporb/core";
import { router } from "expo-router";
import { PiggyBank, Plus, Shield, TrendingDown, TrendingUp } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { useApp, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Label, tap } from "../../ui/components";
import { EmptyState, ProgressBar } from "../../ui/controls";
import { Money, useMoney } from "../../ui/Money";
import { growthStyles, PillButton } from "../growth/components";
import { progressOf } from "../growth/helpers";
import { useDateFormat } from "../growth/hooks";
import { formatPercent } from "./fields";
import { useSubmit } from "./hooks";

export type AssetMode = "savings" | "portfolio";
type Savings = ActionOutput<typeof listSavings>;
type Investment = ActionOutput<typeof listInvestments>["investments"][number];

export const investmentType = (subtype: string | null): InvestmentType =>
  (INVESTMENT_TYPES as readonly string[]).includes(subtype ?? "") ? (subtype as InvestmentType) : "other";

export const openMove = (id: string, mode: string) =>
  router.push({ pathname: "/move", params: { id, mode } });
export const openAsset = (id: string) => router.push({ pathname: "/asset", params: { id } });

export function AssetModeToggle({
  value,
  onChange,
}: {
  value: AssetMode;
  onChange: (mode: AssetMode) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={[styles.toggle, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}>
      {(["savings", "portfolio"] as const).map((mode) => (
        <Pressable
          key={mode}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === mode }}
          onPress={() => {
            tap();
            onChange(mode);
          }}
          style={[styles.toggleItem, value === mode && { backgroundColor: colors.accentLime }]}
        >
          <Text
            style={{
              fontSize: 10,
              fontWeight: value === mode ? "700" : "500",
              color: value === mode ? colors.textOnAccent : colors.textSecondary,
            }}
          >
            {t(`assets.modes.${mode}`)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function AssetsTab({ mode }: { mode: AssetMode }) {
  return mode === "savings" ? <SavingsView /> : <PortfolioView />;
}

function SavingsView() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const { busy, error, submit } = useSubmit();
  const savings = useQuery(listSavings, {});
  if (!savings) return null;
  const addGoal = () => router.push({ pathname: "/asset-form", params: { kind: "goal" } });
  const setup = () =>
    submit(() =>
      run(setupVaults, {
        names: {
          monthly: t("backup.vaults.monthly"),
          yearly: t("backup.vaults.yearly"),
          permanent: t("backup.vaults.permanent"),
        },
      }),
    );

  return (
    <>
      <View style={{ gap: 3 }}>
        <Label tone="secondary" size={11} weight="500">
          {t("assets.totalSavings")}
        </Label>
        <Money amount={savings.total} size={28} />
      </View>

      <View style={growthStyles.between}>
        <Label weight="700">{t("assets.vaults")}</Label>
        <Pressable
          accessibilityRole="button"
          hitSlop={10}
          onPress={() => router.push({ pathname: "/asset-form", params: { kind: "vault" } })}
        >
          <Label tone="accent" size={12} weight="700">
            + {t("accountKinds.vault")}
          </Label>
        </Pressable>
      </View>
      {savings.vaults.length === 0 ? (
        <Card>
          <EmptyState
            icon={Shield}
            title={t("assets.cascadeTitle")}
            body={t("assets.cascadeBody")}
            action={<Button title={t("assets.setupVaults")} loading={busy} onPress={() => void setup()} />}
          />
        </Card>
      ) : (
        <View style={{ gap: 10 }}>
          {savings.vaults.map((vault) => (
            <VaultCard key={vault.id} vault={vault} savings={savings} />
          ))}
        </View>
      )}
      {error && <Label tone="danger">{error}</Label>}

      <View style={[growthStyles.between, { marginTop: 4 }]}>
        <Label weight="700">{t("assets.goals")}</Label>
        <Pressable accessibilityRole="button" hitSlop={10} onPress={addGoal}>
          <Label tone="accent" size={12} weight="700">
            + {t("assets.goal")}
          </Label>
        </Pressable>
      </View>
      {savings.goals.length === 0 ? (
        <Card>
          <EmptyState
            icon={PiggyBank}
            title={t("assets.noGoals")}
            body={t("assets.noGoalsBody")}
            action={
              <PillButton icon={Plus} variant="primary" title={t("assets.newGoal")} onPress={addGoal} />
            }
          />
        </Card>
      ) : (
        savings.goals.map((goal) => <GoalCard key={goal.id} goal={goal} color={colors.accentLime} />)
      )}
    </>
  );
}

function VaultCard({ vault, savings }: { vault: Savings["vaults"][number]; savings: Savings }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const accent =
    vault.subtype === "permanent"
      ? colors.accentLimeInk
      : vault.subtype === "yearly"
        ? colors.accentIndigo
        : colors.accentMint;
  const target = savings.vaults.find((item) => item.id === vault.sweepToId);
  const subtitle =
    target && vault.sweepEvery
      ? t(`assets.sweepSummary.${vault.sweepEvery}`, { name: target.name })
      : vault.subtype === "permanent"
        ? t("assets.permanentBody")
        : t("assets.noSweep");
  return (
    <Pressable accessibilityRole="button" onPress={() => openAsset(vault.id)}>
      <Card style={[growthStyles.row, { padding: 12, borderRadius: 18, gap: 12 }]}>
        <View style={[styles.icon, { backgroundColor: colors.bgCardElevated }]}>
          <Shield size={18} color={accent} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Label size={13} weight="700" numberOfLines={1}>
            {vault.name}
          </Label>
          <Label tone="secondary" size={10} numberOfLines={2}>
            {subtitle}
          </Label>
        </View>
        <View style={{ alignItems: "flex-end", gap: 4 }}>
          <Label size={13} weight="700" style={{ fontVariant: ["tabular-nums"] }}>
            {money.masked(vault.balance)}
          </Label>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => openMove(vault.id, "deposit")}>
              <Label size={11} weight="600" style={{ color: accent }}>
                {t("assets.deposit")}
              </Label>
            </Pressable>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => openMove(vault.id, "withdraw")}>
              <Label tone="secondary" size={11} weight="600">
                {t("assets.withdraw")}
              </Label>
            </Pressable>
          </View>
        </View>
      </Card>
    </Pressable>
  );
}

function GoalCard({ goal, color }: { goal: Savings["goals"][number]; color: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const format = useDateFormat();
  const progress = progressOf(goal.balance, goal.targetAmount ?? 0);
  return (
    <Pressable accessibilityRole="button" onPress={() => openAsset(goal.id)}>
      <Card style={{ gap: 12 }}>
        <View style={{ gap: 4 }}>
          <Label size={14} weight="700" numberOfLines={1}>
            {goal.name}
          </Label>
          <Money amount={goal.balance} size={20} />
        </View>
        {goal.targetAmount ? (
          <View style={{ gap: 6 }}>
            <View style={growthStyles.between}>
              <Label tone="secondary" size={11}>
                {t("assets.progress")}
              </Label>
              <Label size={11} weight="700" style={{ color: colors.accentMint }}>
                {Math.round(Math.min(1, progress) * 100)}%
              </Label>
            </View>
            <ProgressBar value={progress} color={color} height={7} />
            <View style={growthStyles.between}>
              <Label tone="muted" size={11}>
                {goal.deadline ? format(goal.deadline) : ""}
              </Label>
              <Label tone="muted" size={11}>
                {t("assets.targetOf", { amount: money.masked(goal.targetAmount) })}
              </Label>
            </View>
          </View>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <PillButton
            flex
            variant="elevated"
            title={t("assets.withdraw")}
            onPress={() => openMove(goal.id, "withdraw")}
          />
          <PillButton
            flex
            variant="primary"
            title={t("assets.deposit")}
            onPress={() => openMove(goal.id, "deposit")}
          />
        </View>
      </Card>
    </Pressable>
  );
}

function PortfolioView() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const portfolio = useQuery(listInvestments, {});
  if (!portfolio) return null;
  const up = portfolio.gain >= 0;
  const palette = [
    colors.accentLime,
    colors.accentIndigo,
    colors.accentCoral,
    colors.accentMint,
    "#E5A23C",
    colors.textMuted,
  ];
  const totals = new Map<InvestmentType, number>();
  for (const item of portfolio.investments) {
    if (item.value <= 0) continue;
    const type = investmentType(item.subtype);
    totals.set(type, (totals.get(type) ?? 0) + item.value);
  }
  const segments = [...totals]
    .sort((a, b) => b[1] - a[1])
    .map(([type, value], i) => ({ type, value, color: palette[i % palette.length] as string }));

  return (
    <>
      <View style={growthStyles.between}>
        <View style={{ flex: 1, gap: 2 }}>
          <Label tone="secondary" size={11} weight="500">
            {t("assets.portfolioValue")}
          </Label>
          <Money amount={portfolio.value} size={24} />
        </View>
        {portfolio.basis > 0 && (
          <View
            style={[styles.roi, { backgroundColor: up ? colors.accentLimeDark : `${colors.accentCoral}26` }]}
          >
            <Label size={11} weight="700" style={{ color: up ? colors.accentLimeInk : colors.accentCoral }}>
              {formatPercent(portfolio.roi)}
            </Label>
          </View>
        )}
      </View>
      {portfolio.series.length > 1 && <ValueChart values={portfolio.series.map((point) => point.value)} />}
      <Card style={{ padding: 14, borderRadius: 22 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Donut segments={segments} count={portfolio.investments.length} />
          <View style={{ flex: 1, gap: 5 }}>
            {segments.length === 0 && (
              <Label tone="secondary" size={11}>
                {t("assets.noAllocation")}
              </Label>
            )}
            {segments.map((segment) => (
              <View key={segment.type} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: segment.color }} />
                <Label tone="secondary" size={11} weight="500" style={{ flex: 1 }} numberOfLines={1}>
                  {t(`assets.investmentTypes.${segment.type}`)}
                </Label>
                <Label size={11} weight="700">
                  {Math.round((segment.value / Math.max(1, portfolio.value)) * 100)}%
                </Label>
              </View>
            ))}
          </View>
        </View>
        <PillButton
          icon={Plus}
          variant="primary"
          title={t("assets.addInvestment")}
          onPress={() => router.push({ pathname: "/asset-form", params: { kind: "investment" } })}
        />
      </Card>
      {portfolio.investments.map((item) => (
        <InvestmentCard key={item.id} item={item} />
      ))}
    </>
  );
}

function InvestmentCard({ item }: { item: Investment }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const up = item.gain >= 0;
  const Trend = up ? TrendingUp : TrendingDown;
  const tone = up ? colors.accentMint : colors.accentCoral;
  return (
    <Pressable accessibilityRole="button" onPress={() => openAsset(item.id)}>
      <Card>
        <View style={growthStyles.between}>
          <View style={{ flex: 1, gap: 4, alignItems: "flex-start" }}>
            <Label size={14} weight="700" numberOfLines={1}>
              {item.name}
            </Label>
            <View style={[styles.tag, { backgroundColor: `${colors.accentIndigo}26` }]}>
              <Label size={10} weight="600" style={{ color: colors.accentIndigo }}>
                {t(`assets.investmentTypes.${investmentType(item.subtype)}`)}
              </Label>
            </View>
          </View>
          <View style={{ alignItems: "flex-end", gap: 4 }}>
            <Label size={14} weight="700" style={{ fontVariant: ["tabular-nums"] }}>
              {money.masked(item.value)}
            </Label>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
              <Trend size={12} color={tone} />
              <Label size={11} weight="700" style={{ color: tone }}>
                {formatPercent(item.roi)}
              </Label>
            </View>
          </View>
        </View>
        <View style={{ height: 1, backgroundColor: colors.borderSubtle }} />
        <View style={growthStyles.between}>
          <Label tone="secondary" size={11} style={{ flex: 1 }} numberOfLines={1}>
            {t("assets.basisOf", { amount: money.masked(item.basis) })}
          </Label>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => openMove(item.id, "sell")}>
            <Label tone="danger" size={11} weight="700">
              {t("assets.sell")}
            </Label>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => openMove(item.id, "value")}
            style={[styles.small, { backgroundColor: colors.accentLime }]}
          >
            <Text style={{ color: colors.textOnAccent, fontSize: 11, fontWeight: "700" }}>
              {t("assets.updateValue")}
            </Text>
          </Pressable>
        </View>
      </Card>
    </Pressable>
  );
}

function ValueChart({ values }: { values: number[] }) {
  const { colors } = useTheme();
  const width = 320;
  const height = 88;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const points = values.map((value, i) => [
    (i / (values.length - 1)) * width,
    height - 6 - ((value - min) / span) * (height - 12),
  ]);
  const line = points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
  return (
    <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors.chartLineStroke} stopOpacity={0.24} />
          <Stop offset="1" stopColor={colors.chartLineStroke} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={`${line} L${width} ${height} L0 ${height} Z`} fill="url(#fill)" />
      <Path d={line} stroke={colors.chartLineStroke} strokeWidth={2.5} fill="none" strokeLinejoin="round" />
    </Svg>
  );
}

function Donut({
  segments,
  count,
}: {
  segments: { type: string; value: number; color: string }[];
  count: number;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const size = 92;
  const stroke = 14;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  let offset = 0;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={colors.bgPill}
          strokeWidth={stroke}
          fill="none"
        />
        {segments.map((segment) => {
          const length = (segment.value / total) * circumference;
          const start = offset;
          offset += length;
          return (
            <Circle
              key={segment.type}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke={segment.color}
              strokeWidth={stroke}
              fill="none"
              strokeDasharray={`${Math.max(0, length - (segments.length > 1 ? 2 : 0))} ${circumference}`}
              strokeDashoffset={-start}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
        })}
      </Svg>
      <Label size={16} weight="700">
        {count}
      </Label>
      <Label tone="secondary" size={10}>
        {t("assets.assetsLabel")}
      </Label>
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: "row", gap: 2, padding: 3, borderRadius: 999, borderWidth: 1 },
  toggleItem: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  roi: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  small: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
});
