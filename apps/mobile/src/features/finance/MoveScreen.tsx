import {
  buyInvestment,
  depositSavings,
  repayDebt,
  sellInvestment,
  updateInvestmentValue,
  withdrawSavings,
} from "@saporb/core";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "react-native";
import { minorToField } from "../../lib/money";
import { useApp } from "../../state/AppProvider";
import { Card, Chip, ChipRow, Field, Label, Section } from "../../ui/components";
import { FormScreen, GradientButton } from "../../ui/controls";
import { Money, useMoney } from "../../ui/Money";
import { useToday } from "../growth/hooks";
import { DateField, timestampOn, WalletField } from "./fields";
import { type FinanceData, useFinanceData, useSubmit } from "./hooks";
import { MoneyField, readMoneyField } from "./MoneyField";
import { type Asset, useAsset } from "./useAsset";

const ACTIONS = {
  deposit: depositSavings,
  withdraw: withdrawSavings,
  buy: buyInvestment,
  sell: sellInvestment,
  repay: repayDebt,
};
export const MOVE_MODES = ["deposit", "withdraw", "buy", "sell", "repay", "value"] as const;
export type MoveMode = (typeof MOVE_MODES)[number];

export function MoveScreen({ id, mode }: { id: string; mode: MoveMode }) {
  const data = useFinanceData();
  const asset = useAsset(id, data.accountById.get(id)?.kind);
  if (!data.ready || !asset) return <FormScreen title="">{null}</FormScreen>;
  return <MoveForm asset={asset} mode={mode} data={data} />;
}

function MoveForm({ asset, mode, data }: { asset: Asset; mode: MoveMode; data: FinanceData }) {
  const { t } = useTranslation();
  const { run } = useApp();
  const money = useMoney();
  const today = useToday();
  const { busy, error, submit } = useSubmit();
  const toField = (value: number) => minorToField(value, money.currency, money.locale);
  const [amount, setAmount] = useState(() => (mode === "value" ? toField(asset.balance) : ""));
  const [walletId, setWalletId] = useState<string | null>(data.wallets[0]?.id ?? null);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");

  const value = readMoneyField(amount, money.currency);
  const limited = mode === "withdraw" || mode === "sell" || mode === "repay";
  const fromWallet =
    mode === "deposit" || mode === "buy" || (mode === "repay" && asset.debtType === "borrowed");
  const tooMuch = limited && (value ?? 0) > asset.balance;
  const valid =
    value !== null && (mode === "value" ? amount.trim() !== "" : value > 0 && walletId !== null && !tooMuch);

  const save = async () => {
    if (value === null) return;
    const ok = await submit(async () => {
      if (mode === "value") await run(updateInvestmentValue, { id: asset.id, value });
      else if (walletId) {
        await run(ACTIONS[mode], {
          id: asset.id,
          walletId,
          amount: value,
          note,
          occurredAt: timestampOn(date),
        });
      }
    });
    if (ok) router.back();
  };

  const onSave = () => {
    const wallet = walletId ? data.accountById.get(walletId) : undefined;
    if (mode === "withdraw" && asset.subtype === "permanent") {
      Alert.alert(t("assets.permanentWarning"), t("assets.permanentWarningBody"), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("assets.withdraw"), style: "destructive", onPress: () => void save() },
      ]);
      return;
    }
    if (fromWallet && wallet && wallet.subtype !== "credit_card" && (value ?? 0) > wallet.balance) {
      Alert.alert(t("finance.lowBalanceTitle"), t("finance.lowBalanceBody", { name: wallet.name }), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("common.save"), onPress: () => void save() },
      ]);
      return;
    }
    void save();
  };

  return (
    <FormScreen
      title={t(`assets.moves.${mode}`)}
      footer={<GradientButton title={t("common.save")} disabled={!valid} loading={busy} onPress={onSave} />}
    >
      <Card>
        <Label tone="secondary" size={12}>
          {asset.name}
        </Label>
        <Money amount={asset.balance} />
      </Card>
      <Section title={mode === "value" ? t("assets.currentValue") : t("finance.amount")}>
        <MoneyField
          value={amount}
          onChangeText={setAmount}
          accessibilityLabel={t("finance.amount")}
          autoFocus
        />
        {limited && asset.balance > 0 && (
          <ChipRow>
            <Chip
              label={t("assets.all")}
              selected={value === asset.balance}
              onPress={() => setAmount(toField(asset.balance))}
            />
          </ChipRow>
        )}
        {tooMuch && (
          <Label tone="danger" size={12}>
            {t("assets.tooMuch", { amount: money.format(asset.balance) })}
          </Label>
        )}
      </Section>
      {mode !== "value" && (
        <>
          <WalletField
            title={fromWallet ? t("assets.fromWallet") : t("assets.intoWallet")}
            data={data}
            value={walletId}
            onChange={setWalletId}
          />
          <DateField title={t("growth.date")} value={date} onChange={(next) => next && setDate(next)} />
          <Section title={t("finance.note")}>
            <Field
              value={note}
              onChangeText={setNote}
              maxLength={500}
              accessibilityLabel={t("finance.note")}
            />
          </Section>
        </>
      )}
      {error && <Label tone="danger">{error}</Label>}
    </FormScreen>
  );
}
