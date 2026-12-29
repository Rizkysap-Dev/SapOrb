import { formatMoney } from "@saporb/core";
import { useCallback } from "react";
import { Text } from "react-native";
import { localeFor } from "../i18n";
import { currencySymbol, formatCompactMoney, splitMoney } from "../lib/money";
import { useApp, useProfile } from "../state/AppProvider";
import { useTheme } from "../theme/ThemeProvider";

export function useMoney() {
  const profile = useProfile();
  const { privacy: hidden, togglePrivacy } = useApp();
  const locale = localeFor(profile.language);
  const currency = profile.currency;

  const format = useCallback((amount: number) => formatMoney(amount, currency, locale), [currency, locale]);
  const masked = useCallback(
    (amount: number) => (hidden ? `${currencySymbol(currency, locale)} •••••` : format(amount)),
    [hidden, currency, locale, format],
  );
  const compact = useCallback(
    (amount: number) => (hidden ? "••••" : formatCompactMoney(amount, currency, locale)),
    [hidden, currency, locale],
  );
  return { currency, locale, hidden, format, masked, compact, toggleHidden: togglePrivacy };
}

/** Two-tone currency text carried over from the original design. */
export function Money({
  amount,
  size = 30,
  color,
  minorColor,
  mask = true,
}: {
  amount: number;
  size?: number;
  color?: string;
  minorColor?: string;
  mask?: boolean;
}) {
  const { colors } = useTheme();
  const money = useMoney();
  const hidden = mask && money.hidden;
  const { major, minor } = hidden
    ? { major: money.masked(amount), minor: "" }
    : splitMoney(money.format(amount));
  return (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      style={{
        color: color ?? colors.textPrimary,
        fontSize: size,
        fontWeight: "700",
        letterSpacing: -0.8,
        fontVariant: ["tabular-nums"],
        flexShrink: 1,
      }}
    >
      {major}
      <Text style={{ color: minorColor ?? colors.textMuted }}>{minor}</Text>
    </Text>
  );
}
