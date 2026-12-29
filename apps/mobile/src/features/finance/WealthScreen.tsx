import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Label, Section } from "../../ui/components";
import { FormScreen } from "../../ui/controls";
import { Money, useMoney } from "../../ui/Money";
import { growthStyles } from "../growth/components";
import { useFinanceData } from "./hooks";
import { WEALTH_GROUPS, wealthBreakdown, wealthGroup } from "./wealth";

export function WealthScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const data = useFinanceData();
  const totals = wealthBreakdown(data.accounts);
  const net = WEALTH_GROUPS.reduce((sum, group) => sum + totals[group], 0);

  return (
    <FormScreen title={t("wealth.title")}>
      <Card style={{ alignItems: "center" }}>
        <Label tone="secondary" size={12}>
          {t("home.netWorth")}
        </Label>
        <Money amount={net} />
      </Card>
      {WEALTH_GROUPS.map((group) => {
        const accounts = data.accounts.filter(
          (account) => wealthGroup(account) === group && (!account.archived || account.balance !== 0),
        );
        if (!accounts.length) return null;
        return (
          <Section key={group} title={`${t(`wealth.groups.${group}`)} • ${money.masked(totals[group])}`}>
            <Card style={{ gap: 12 }}>
              {accounts.map((account) => (
                <Pressable
                  key={account.id}
                  accessibilityRole="button"
                  onPress={() =>
                    router.push({
                      pathname: account.kind === "wallet" ? "/wallet" : "/asset",
                      params: { id: account.id },
                    })
                  }
                >
                  <View style={growthStyles.between}>
                    <Label size={13} style={{ flex: 1 }} numberOfLines={1}>
                      {account.name}
                    </Label>
                    <Label
                      size={13}
                      weight="600"
                      style={{ color: account.balance < 0 ? colors.accentCoral : colors.textPrimary }}
                    >
                      {money.masked(account.balance)}
                    </Label>
                  </View>
                </Pressable>
              ))}
            </Card>
          </Section>
        );
      })}
    </FormScreen>
  );
}
