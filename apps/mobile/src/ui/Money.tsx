import { formatMoney } from "@saporb/core";
import { Text } from "react-native";
import { localeFor } from "../i18n";
import { splitMoney } from "../lib/money";
import { useProfile } from "../state/AppProvider";
import { useTheme } from "../theme/ThemeProvider";

/** Two-tone currency text carried over from the original design. */
export function Money({ amount, size = 30 }: { amount: number; size?: number }) {
  const { colors } = useTheme();
  const profile = useProfile();
  const { major, minor } = splitMoney(formatMoney(amount, profile.currency, localeFor(profile.language)));
  return (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      style={{
        color: colors.textPrimary,
        fontSize: size,
        fontWeight: "700",
        letterSpacing: -0.8,
        fontVariant: ["tabular-nums"],
      }}
    >
      {major}
      <Text style={{ color: colors.textMuted }}>{minor}</Text>
    </Text>
  );
}
