import { WALLET_TYPES, type WalletType } from "@saporb/contracts";
import { formatMoney, listAccounts } from "@saporb/core";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { localeFor } from "../../i18n";
import { useProfile, useQuery } from "../../state/AppProvider";
import { Card, Label } from "../../ui/components";

export function WalletList() {
  const { t } = useTranslation();
  const profile = useProfile();
  const accounts = useQuery(listAccounts, {});
  if (!accounts) return null;
  const wallets = accounts.filter((account) => account.kind === "wallet");
  if (wallets.length === 0) return <Label tone="secondary">{t("finance.empty")}</Label>;

  return (
    <View style={{ gap: 10 }}>
      {wallets.map((wallet) => {
        const type = WALLET_TYPES.includes(wallet.subtype as WalletType)
          ? (wallet.subtype as WalletType)
          : null;
        return (
          <Card key={wallet.id} style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Label weight="700" numberOfLines={1}>
                {wallet.name}
              </Label>
              {type && (
                <Label tone="secondary" size={12}>
                  {t(`walletTypes.${type}`)}
                </Label>
              )}
            </View>
            <Label weight="700" style={{ fontVariant: ["tabular-nums"] }}>
              {formatMoney(wallet.balance, wallet.currency, localeFor(profile.language))}
            </Label>
          </Card>
        );
      })}
    </View>
  );
}
