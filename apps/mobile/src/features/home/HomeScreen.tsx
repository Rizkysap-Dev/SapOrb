import { formatMoney, getFinanceSummary } from "@saporb/core";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { localeFor } from "../../i18n";
import { greetingKey, initials } from "../../lib/locale";
import { useProfile, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Label, Screen, Section } from "../../ui/components";
import { Money } from "../../ui/Money";
import { WalletList } from "../finance/WalletList";

export function HomeScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const profile = useProfile();
  const summary = useQuery(getFinanceSummary, {});
  const now = new Date();
  const locale = localeFor(profile.language);
  const date = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(
    now,
  );

  return (
    <Screen>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: colors.accentIndigo,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: colors.avatarInk, fontSize: 13, fontWeight: "700" }}>
            {initials(profile.name)}
          </Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Label tone="secondary" size={11} numberOfLines={1}>
            {t(`home.${greetingKey(now.getHours())}`)} • {date}
          </Label>
          <Label size={15} weight="700" numberOfLines={1}>
            {profile.name}
          </Label>
        </View>
      </View>

      {profile.modules.includes("finance") && (
        <>
          <Card style={{ padding: 20 }}>
            <Label tone="secondary" size={12} weight="600">
              {t("home.netWorth")}
            </Label>
            <Money amount={summary?.netWorth ?? 0} size={34} />
            <Label tone="secondary" size={12}>
              {t("home.liquid")}: {formatMoney(summary?.liquid ?? 0, profile.currency, locale)}
            </Label>
          </Card>
          <Section title={t("home.wallets")}>
            <WalletList />
          </Section>
        </>
      )}
    </Screen>
  );
}
