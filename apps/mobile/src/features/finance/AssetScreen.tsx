import { SWEEP_PERIODS, type SweepPeriod } from "@saporb/contracts";
import { archiveAsset, listEntries, listSavings, setVaultSweep, writeOffDebt } from "@saporb/core";
import { router } from "expo-router";
import { Pencil } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";
import { useApp, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Chip, ChipRow, Label, Section } from "../../ui/components";
import { FormScreen, IconButton, ProgressBar } from "../../ui/controls";
import { Money, useMoney } from "../../ui/Money";
import { growthStyles, PillButton } from "../growth/components";
import { progressOf } from "../growth/helpers";
import { useDateFormat } from "../growth/hooks";
import { investmentType, openMove } from "./AssetsTab";
import { EntryRow } from "./EntryRow";
import { formatPercent } from "./fields";
import { type FinanceData, useFinanceData, useSubmit } from "./hooks";
import { type Asset, useAsset } from "./useAsset";

export function AssetScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const data = useFinanceData();
  const account = data.accountById.get(id);
  const asset = useAsset(id, account?.kind);
  if (!data.ready || (account && asset === undefined)) return <FormScreen title="">{null}</FormScreen>;
  if (!asset) {
    return (
      <FormScreen title="">
        <Label tone="secondary">{t("growth.missing")}</Label>
      </FormScreen>
    );
  }
  return <AssetDetail asset={asset} data={data} />;
}

function AssetDetail({ asset, data }: { asset: Asset; data: FinanceData }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const money = useMoney();
  const format = useDateFormat();
  const { busy, error, submit } = useSubmit();
  const entries = useQuery(listEntries, { accountId: asset.id, limit: 20 });
  const { kind } = asset;

  const archive = () => {
    if (asset.balance !== 0) {
      Alert.alert(t("assets.archive"), t("assets.archiveBlocked"));
      return;
    }
    Alert.alert(t("assets.archive"), t("finance.archiveBody", { name: asset.name }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("finance.archive"),
        style: "destructive",
        onPress: async () => {
          if (await submit(() => run(archiveAsset, { id: asset.id }))) router.back();
        },
      },
    ]);
  };

  const writeOff = () =>
    Alert.alert(t("debts.writeOff"), t("debts.writeOffBody", { amount: money.format(asset.balance) }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("debts.writeOff"),
        style: "destructive",
        onPress: () => void submit(() => run(writeOffDebt, { id: asset.id })),
      },
    ]);

  const subtitle =
    kind === "investment"
      ? t(`assets.investmentTypes.${investmentType(asset.subtype)}`)
      : kind === "debt"
        ? t(`debts.types.${asset.debtType ?? "borrowed"}`)
        : t(`accountKinds.${kind}`);

  return (
    <FormScreen
      title={asset.name}
      right={
        <IconButton
          icon={Pencil}
          label={t("common.edit")}
          onPress={() => router.push({ pathname: "/asset-form", params: { kind, id: asset.id } })}
        />
      }
    >
      <Card>
        <Label tone="secondary" size={12}>
          {subtitle}
        </Label>
        <Money amount={asset.balance} />
        {kind === "goal" && asset.targetAmount ? (
          <>
            <ProgressBar value={progressOf(asset.balance, asset.targetAmount)} color={colors.accentLime} />
            <Label tone="secondary" size={12}>
              {t("assets.targetOf", { amount: money.masked(asset.targetAmount) })}
              {asset.deadline ? ` • ${format(asset.deadline)}` : ""}
            </Label>
          </>
        ) : null}
        {kind === "investment" && (
          <Label
            size={12}
            weight="600"
            style={{ color: (asset.gain ?? 0) >= 0 ? colors.accentMint : colors.accentCoral }}
          >
            {money.masked(asset.gain ?? 0)} ({formatPercent(asset.roi ?? 0)}) •{" "}
            {t("assets.basisOf", { amount: money.masked(asset.basis ?? 0) })}
          </Label>
        )}
        {kind === "debt" && (
          <>
            <ProgressBar
              value={progressOf(asset.paid ?? 0, asset.original ?? 0)}
              color={asset.debtType === "lent" ? colors.accentMint : colors.accentCoral}
            />
            <Label tone="secondary" size={12}>
              {t("debts.paidOf", {
                paid: money.masked(asset.paid ?? 0),
                total: money.masked(asset.original ?? 0),
              })}
              {asset.deadline ? ` • ${t("debts.dueOn", { date: format(asset.deadline) })}` : ""}
            </Label>
            {asset.note ? <Label size={12}>{asset.note}</Label> : null}
          </>
        )}
      </Card>

      {(kind === "vault" || kind === "goal") && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <PillButton
            flex
            variant="primary"
            title={t("assets.deposit")}
            onPress={() => openMove(asset.id, "deposit")}
          />
          <PillButton
            flex
            title={t("assets.withdraw")}
            disabled={asset.balance <= 0}
            onPress={() => openMove(asset.id, "withdraw")}
          />
        </View>
      )}
      {kind === "investment" && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <PillButton
            flex
            variant="primary"
            title={t("assets.updateValue")}
            onPress={() => openMove(asset.id, "value")}
          />
          <PillButton flex title={t("assets.buy")} onPress={() => openMove(asset.id, "buy")} />
          <PillButton
            flex
            title={t("assets.sell")}
            disabled={asset.balance <= 0}
            onPress={() => openMove(asset.id, "sell")}
          />
        </View>
      )}
      {kind === "debt" && asset.balance > 0 && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <PillButton
            flex
            variant="primary"
            title={t("debts.repay")}
            onPress={() => openMove(asset.id, "repay")}
          />
          <PillButton flex title={t("debts.writeOff")} onPress={writeOff} />
        </View>
      )}

      {kind === "vault" && <SweepSettings vault={asset} />}

      {kind === "investment" && asset.history && asset.history.length > 0 && (
        <Section title={t("assets.valueHistory")}>
          <Card style={{ gap: 10 }}>
            {asset.history.slice(0, 10).map((point) => (
              <View key={`${point.at}-${point.value}`} style={growthStyles.between}>
                <Label tone="secondary" size={12}>
                  {new Intl.DateTimeFormat(money.locale, { dateStyle: "medium" }).format(point.at)}
                </Label>
                <Label size={12} weight="600">
                  {money.masked(point.value)}{" "}
                  <Label
                    size={11}
                    style={{ color: point.change >= 0 ? colors.accentMint : colors.accentCoral }}
                  >
                    {point.change >= 0 ? "+" : ""}
                    {money.masked(point.change)}
                  </Label>
                </Label>
              </View>
            ))}
          </Card>
        </Section>
      )}

      {entries && entries.length > 0 && (
        <Section title={t("assets.history")}>
          <View style={{ gap: 8 }}>
            {entries.map((entry) => (
              <EntryRow key={entry.id} entry={entry} data={data} />
            ))}
          </View>
        </Section>
      )}
      {error && <Label tone="danger">{error}</Label>}
      <Button variant="secondary" title={t("assets.archive")} loading={busy} onPress={archive} />
    </FormScreen>
  );
}

function SweepSettings({ vault }: { vault: Asset }) {
  const { t } = useTranslation();
  const { run } = useApp();
  const { error, submit } = useSubmit();
  const savings = useQuery(listSavings, {});
  const others = savings?.vaults.filter((item) => item.id !== vault.id) ?? [];
  const save = (toId: string | null, every: SweepPeriod | null) =>
    void submit(() => run(setVaultSweep, { id: vault.id, sweep: toId && every ? { toId, every } : null }));
  const target = vault.sweepToId ?? others[0]?.id ?? null;

  return (
    <Section title={t("assets.sweep")}>
      <Label tone="secondary" size={12}>
        {t("assets.sweepBody")}
      </Label>
      <ChipRow>
        <Chip label={t("assets.sweepOff")} selected={!vault.sweepEvery} onPress={() => save(null, null)} />
        {target &&
          SWEEP_PERIODS.map((period) => (
            <Chip
              key={period}
              label={t(`bills.frequencies.${period}`)}
              selected={vault.sweepEvery === period}
              onPress={() => save(target, period)}
            />
          ))}
      </ChipRow>
      {vault.sweepEvery && (
        <>
          <Label tone="secondary" size={12}>
            {t("assets.sweepInto")}
          </Label>
          <ChipRow>
            {others.map((item) => (
              <Chip
                key={item.id}
                label={item.name}
                selected={vault.sweepToId === item.id}
                onPress={() => save(item.id, vault.sweepEvery ?? "monthly")}
              />
            ))}
          </ChipRow>
        </>
      )}
      {error && (
        <Label tone="danger" size={12}>
          {t("assets.sweepLoop")}
        </Label>
      )}
    </Section>
  );
}
