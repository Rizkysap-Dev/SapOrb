import { DEBT_TYPES, type DebtType, INVESTMENT_TYPES, type InvestmentType } from "@saporb/contracts";
import { createDebt, createGoal, createInvestment, createVault, updateAsset } from "@saporb/core";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { minorToField } from "../../lib/money";
import { useApp } from "../../state/AppProvider";
import { Chip, ChipRow, Field, Label, Section } from "../../ui/components";
import { FormScreen, GradientButton, Segmented } from "../../ui/controls";
import { useMoney } from "../../ui/Money";
import { useToday } from "../growth/hooks";
import { investmentType } from "./AssetsTab";
import { DateField, timestampOn, WalletField } from "./fields";
import { type FinanceData, useFinanceData, useSubmit } from "./hooks";
import { MoneyField, readMoneyField } from "./MoneyField";
import { type Asset, useAsset } from "./useAsset";

export const ASSET_FORM_KINDS = ["vault", "goal", "investment", "debt"] as const;
export type AssetFormKind = (typeof ASSET_FORM_KINDS)[number];

export function AssetFormScreen({ kind, id }: { kind: AssetFormKind; id?: string }) {
  const data = useFinanceData();
  const asset = useAsset(id ?? "", id ? kind : undefined);
  if (!data.ready || (id && !asset)) return <FormScreen title="">{null}</FormScreen>;
  return <AssetForm kind={kind} data={data} asset={asset ?? undefined} />;
}

function AssetForm({ kind, data, asset }: { kind: AssetFormKind; data: FinanceData; asset?: Asset }) {
  const { t } = useTranslation();
  const { run } = useApp();
  const money = useMoney();
  const today = useToday();
  const { busy, error, submit } = useSubmit();
  const [name, setName] = useState(asset?.name ?? "");
  const [amount, setAmount] = useState(() =>
    asset?.targetAmount ? minorToField(asset.targetAmount, money.currency, money.locale) : "",
  );
  const [opening, setOpening] = useState("");
  const [deadline, setDeadline] = useState<string | null>(asset?.deadline ?? null);
  const [type, setType] = useState<InvestmentType>(asset ? investmentType(asset.subtype) : "stocks");
  const [debtType, setDebtType] = useState<DebtType>(asset?.debtType ?? "lent");
  const [walletId, setWalletId] = useState<string | null>(data.wallets[0]?.id ?? null);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState(asset?.note ?? "");

  const value = readMoneyField(amount, money.currency);
  const start = readMoneyField(opening, money.currency);
  const needsAmount = kind === "goal" || (!asset && (kind === "investment" || kind === "debt"));
  const valid = name.trim().length > 0 && (!needsAmount || (value ?? 0) > 0) && start !== null;

  const save = async () => {
    const total = value ?? 0;
    const occurredAt = timestampOn(date);
    const ok = await submit(async () => {
      if (asset) {
        await run(updateAsset, {
          id: asset.id,
          name,
          ...(kind === "goal" ? { targetAmount: total, deadline } : {}),
          ...(kind === "investment" ? { investmentType: type } : {}),
          ...(kind === "debt" ? { deadline, note } : {}),
        });
      } else if (kind === "vault") await run(createVault, { name });
      else if (kind === "goal")
        await run(createGoal, { name, targetAmount: total, deadline, openingBalance: start ?? 0 });
      else if (kind === "investment")
        await run(createInvestment, { name, type, amount: total, walletId, occurredAt });
      else
        await run(createDebt, {
          name,
          type: debtType,
          amount: total,
          walletId,
          dueDate: deadline,
          note,
          occurredAt,
        });
    });
    if (ok) router.back();
  };

  return (
    <FormScreen
      title={asset ? t("assets.edit") : t(`assets.new.${kind}`)}
      footer={
        <GradientButton
          title={t("common.save")}
          disabled={!valid}
          loading={busy}
          onPress={() => void save()}
        />
      }
    >
      {kind === "debt" && !asset && (
        <Segmented
          value={debtType}
          onChange={setDebtType}
          options={DEBT_TYPES.map((item) => ({ value: item, label: t(`debts.types.${item}`) }))}
        />
      )}
      <Field
        value={name}
        onChangeText={setName}
        placeholder={t(`assets.placeholders.${kind}`)}
        accessibilityLabel={t(`assets.placeholders.${kind}`)}
        maxLength={60}
        autoFocus={!asset}
      />
      {kind === "investment" && (
        <Section title={t("assets.investmentType")}>
          <ChipRow>
            {INVESTMENT_TYPES.map((item) => (
              <Chip
                key={item}
                label={t(`assets.investmentTypes.${item}`)}
                selected={type === item}
                onPress={() => setType(item)}
              />
            ))}
          </ChipRow>
        </Section>
      )}
      {needsAmount && (
        <Section title={kind === "goal" ? t("assets.target") : t("finance.amount")}>
          <MoneyField value={amount} onChangeText={setAmount} accessibilityLabel={t("finance.amount")} />
        </Section>
      )}
      {kind === "goal" && !asset && (
        <Section title={t("assets.alreadySaved")}>
          <MoneyField
            value={opening}
            onChangeText={setOpening}
            accessibilityLabel={t("assets.alreadySaved")}
          />
        </Section>
      )}
      {!asset && (kind === "investment" || kind === "debt") && (
        <>
          <WalletField
            title={
              kind === "debt" && debtType === "borrowed" ? t("assets.intoWallet") : t("assets.fromWallet")
            }
            data={data}
            value={walletId}
            onChange={setWalletId}
            noneLabel={t("assets.noWallet")}
          />
          {!walletId && (
            <Label tone="secondary" size={12}>
              {t("assets.noWalletBody")}
            </Label>
          )}
          <DateField title={t("growth.date")} value={date} onChange={(next) => next && setDate(next)} />
        </>
      )}
      {(kind === "goal" || kind === "debt") && (
        <DateField
          title={kind === "goal" ? t("plans.deadline") : t("debts.dueDate")}
          value={deadline}
          onChange={setDeadline}
          optional
        />
      )}
      {kind === "debt" && (
        <Section title={t("finance.note")}>
          <Field value={note} onChangeText={setNote} maxLength={500} accessibilityLabel={t("finance.note")} />
        </Section>
      )}
      {error && <Label tone="danger">{error}</Label>}
    </FormScreen>
  );
}
