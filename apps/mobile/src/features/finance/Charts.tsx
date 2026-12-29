import type { ChartBucket, ChartPeriod, Forecast } from "@saporb/core";
import { Flame, ShieldCheck, TriangleAlert } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { useTheme } from "../../theme/ThemeProvider";
import { Label } from "../../ui/components";
import { useMoney } from "../../ui/Money";

export function SpendingChart({ buckets, period }: { buckets: ChartBucket[]; period: ChartPeriod }) {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const money = useMoney();
  const max = Math.max(1, ...buckets.map((bucket) => bucket.amount));
  const peak = buckets.reduce(
    (best, bucket, i) => (bucket.amount > (buckets[best]?.amount ?? 0) ? i : best),
    0,
  );
  const top = buckets[peak];
  const label = (bucket: ChartBucket) =>
    new Intl.DateTimeFormat(
      money.locale,
      period === "year" ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" },
    ).format(bucket.start);

  return (
    <View style={[styles.chart, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}>
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <RadialGradient id="glow" cx="85%" cy="15%" r="90%">
            <Stop offset="0" stopColor={colors.chartCardGlow} />
            <Stop offset="1" stopColor={colors.bgCard} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#glow)" />
      </Svg>
      <View style={styles.between}>
        <Label size={13} weight="600">
          {t(`finance.chart.${period}`)}
        </Label>
        {top && top.amount > 0 && (
          <View
            style={[
              styles.peak,
              { backgroundColor: colors.bgCardElevated, borderColor: colors.borderSubtle },
            ]}
          >
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.accentMint }} />
            <Label size={10} weight="700">
              {money.compact(top.amount)} • {label(top)}
            </Label>
          </View>
        )}
      </View>
      <View style={styles.bars}>
        {buckets.map((bucket, i) => {
          const isPeak = i === peak && bucket.amount > 0;
          const ratio = bucket.amount > 0 ? Math.max(0.32, bucket.amount / max) : 0.28;
          return (
            <View
              key={bucket.start}
              accessible
              accessibilityLabel={`${label(bucket)}: ${money.masked(bucket.amount)}`}
              style={{ flex: 1, alignItems: "center", gap: 4 }}
            >
              <View
                style={{
                  width: 4,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: isPeak
                    ? colors.accentMint
                    : scheme === "dark"
                      ? "rgba(255,255,255,0.53)"
                      : "#94A3B8",
                }}
              />
              <View
                style={{
                  width: 14,
                  height: Math.max(22, 84 * ratio),
                  borderRadius: 7,
                  backgroundColor: isPeak ? colors.pillActiveBg : colors.bgPill,
                }}
              />
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function ForecastCard({ forecast }: { forecast: Forecast }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const color = { safe: colors.accentMint, caution: "#F59E0B", critical: colors.accentCoral }[
    forecast.status
  ];
  const Icon = { safe: ShieldCheck, caution: TriangleAlert, critical: Flame }[forecast.status];
  const runway = forecast.runwayDays === null ? "—" : t("finance.days", { count: forecast.runwayDays });

  return (
    <View style={[styles.forecast, { backgroundColor: colors.bgCard, borderColor: `${color}59` }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Icon size={20} color={color} />
        <View style={{ flex: 1, gap: 2 }}>
          <Label tone="secondary" size={10} weight="700">
            {t("finance.forecastTitle")}
          </Label>
          <Label weight="700">{t(`finance.forecast.${forecast.status}`)}</Label>
        </View>
        <View style={[styles.badge, { backgroundColor: `${color}26` }]}>
          <Label size={12} weight="700" style={{ color }}>
            {runway}
          </Label>
        </View>
      </View>
      <Label tone="secondary" size={12}>
        {forecast.runwayDays === null
          ? t("finance.forecastEmpty")
          : t(`finance.forecastBody.${forecast.status}`)}
      </Label>
      <View style={{ height: 1, backgroundColor: colors.borderSubtle }} />
      <View style={styles.between}>
        <View style={{ gap: 4 }}>
          <Label tone="secondary" size={11}>
            {t("finance.dailyBurn")}
          </Label>
          <Label weight="700">{money.masked(forecast.dailyBurn)}</Label>
        </View>
        <View style={{ gap: 4, alignItems: "flex-end" }}>
          <Label tone="secondary" size={11}>
            {t("finance.projected")}
          </Label>
          <Label weight="700" style={{ color }}>
            {money.masked(forecast.projectedExpense)}
          </Label>
        </View>
      </View>
      {forecast.upcomingBills > 0 && (
        <Label tone="secondary" size={11}>
          {t("bills.included", { amount: money.masked(forecast.upcomingBills) })}
        </Label>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { padding: 14, gap: 14, borderRadius: 22, borderWidth: 1, overflow: "hidden" },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  peak: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  bars: { flexDirection: "row", alignItems: "flex-end", height: 92 },
  forecast: { padding: 16, gap: 14, borderRadius: 20, borderWidth: 1 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
});
