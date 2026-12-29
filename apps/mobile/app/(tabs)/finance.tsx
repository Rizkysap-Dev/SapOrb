import { useTranslation } from "react-i18next";
import { WalletList } from "../../src/features/finance/WalletList";
import { Label, Screen, Section } from "../../src/ui/components";

export default function FinanceRoute() {
  const { t } = useTranslation();
  return (
    <Screen>
      <Label size={24} weight="700">
        {t("finance.title")}
      </Label>
      <Section title={t("finance.wallets")}>
        <WalletList />
      </Section>
    </Screen>
  );
}
