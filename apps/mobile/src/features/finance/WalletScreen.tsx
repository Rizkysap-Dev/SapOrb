import { WALLET_TYPES, type WalletType } from "@saporb/contracts";
import { adjustBalance, archiveWallet, createWallet, listEntries, updateWallet } from "@saporb/core";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";
import { minorToField } from "../../lib/money";
import { useApp, useQuery } from "../../state/AppProvider";
import { Button, Card, Chip, ChipRow, Field, Label, Section } from "../../ui/components";
import { FormScreen, GradientButton } from "../../ui/controls";
import { Money, useMoney } from "../../ui/Money";
import { EntryRow } from "./EntryRow";
import { type FinanceData, useFinanceData, useSubmit } from "./hooks";
import { MoneyField, readMoneyField } from "./MoneyField";

type Wallet = FinanceData["wallets"][number];

export function WalletScreen({ id }: { id?: string }) {
  const data = useFinanceData();
  if (!data.ready) return <FormScreen title="">{null}</FormScreen>;
  const wallet = id ? data.accountById.get(id) : undefined;
  return <WalletForm data={data} wallet={wallet} />;
}

function WalletForm({ data, wallet }: { data: FinanceData; wallet?: Wallet }) {
  const { t } = useTranslation();
  const { run } = useApp();
  const money = useMoney();
  const { busy, error, submit } = useSubmit();

  const initialType = (WALLET_TYPES as readonly string[]).includes(wallet?.subtype ?? "")
    ? (wallet?.subtype as WalletType)
    : "bank";
  const [name, setName] = useState(wallet?.name ?? "");
  const [type, setType] = useState<WalletType>(initialType);
  const [amount, setAmount] = useState(() =>
    wallet ? minorToField(Math.abs(wallet.balance), money.currency, money.locale) : "",
  );
  const [negative, setNegative] = useState(wallet ? wallet.balance < 0 : false);

  const parsed = readMoneyField(amount, money.currency);
  const balance = parsed === null ? null : negative ? -parsed : parsed;
  const valid = name.trim().length > 0 && balance !== null;

  const save = async () => {
    if (balance === null) return;
    const ok = await submit(async () => {
      if (!wallet) {
        await run(createWallet, { name, type, openingBalance: balance });
        return;
      }
      if (name.trim() !== wallet.name || type !== wallet.subtype)
        await run(updateWallet, { id: wallet.id, name, type });
      if (balance !== wallet.balance) await run(adjustBalance, { accountId: wallet.id, balance });
    });
    if (ok) router.back();
  };

  const archive = () => {
    if (!wallet) return;
    if (wallet.balance !== 0) {
      Alert.alert(t("finance.archiveWallet"), t("finance.archiveBlocked"));
      return;
    }
    Alert.alert(t("finance.archiveWallet"), t("finance.archiveBody", { name: wallet.name }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("finance.archive"),
        style: "destructive",
        onPress: async () => {
          if (await submit(() => run(archiveWallet, { id: wallet.id }))) router.back();
        },
      },
    ]);
  };

  return (
    <FormScreen
      title={wallet ? t("finance.editWallet") : t("finance.addWallet")}
      footer={
        <GradientButton
          title={t("common.save")}
          disabled={!valid}
          loading={busy}
          onPress={() => void save()}
        />
      }
    >
      {wallet && (
        <Card>
          <Label tone="secondary" size={12}>
            {t("finance.balance")}
          </Label>
          <Money amount={wallet.balance} />
        </Card>
      )}
      <Section title={t("finance.walletName")}>
        <Field
          value={name}
          onChangeText={setName}
          maxLength={60}
          accessibilityLabel={t("finance.walletName")}
        />
      </Section>
      <Section title={t("finance.walletType")}>
        <ChipRow>
          {WALLET_TYPES.map((item) => (
            <Chip
              key={item}
              label={t(`walletTypes.${item}`)}
              selected={type === item}
              onPress={() => {
                setType(item);
                if (!wallet) setNegative(item === "credit_card");
              }}
            />
          ))}
        </ChipRow>
      </Section>
      <Section title={wallet ? t("finance.actualBalance") : t("finance.openingBalance")}>
        <MoneyField value={amount} onChangeText={setAmount} accessibilityLabel={t("finance.balance")} />
        <ChipRow>
          <Chip label={t("finance.positive")} selected={!negative} onPress={() => setNegative(false)} />
          <Chip label={t("finance.negative")} selected={negative} onPress={() => setNegative(true)} />
        </ChipRow>
        {wallet && balance !== null && balance !== wallet.balance && (
          <Label tone="secondary" size={12}>
            {t("finance.adjustmentHint", { amount: money.format(balance - wallet.balance) })}
          </Label>
        )}
      </Section>
      {error && <Label tone="danger">{error}</Label>}
      {wallet && (
        <>
          <WalletHistory id={wallet.id} data={data} />
          <Button variant="secondary" title={t("finance.archiveWallet")} onPress={archive} />
        </>
      )}
    </FormScreen>
  );
}

function WalletHistory({ id, data }: { id: string; data: FinanceData }) {
  const { t } = useTranslation();
  const entries = useQuery(listEntries, { accountId: id, limit: 10 });
  if (!entries?.length) return null;
  return (
    <Section title={t("finance.recent")}>
      <View style={{ gap: 8 }}>
        {entries.map((entry) => (
          <EntryRow key={entry.id} entry={entry} data={data} />
        ))}
      </View>
    </Section>
  );
}
