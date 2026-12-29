import type { LedgerEntry } from "@saporb/contracts";
import { currencyDigits, deleteEntry, getEntry, recordEntry, updateEntry } from "@saporb/core";
import { router } from "expo-router";
import { Calendar, ChevronDown, Delete, ScanLine, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import {
  currencySymbol,
  decimalSeparator,
  displayKeypad,
  formatCompactMoney,
  keypadToMinor,
  minorToKeypad,
  pressKey,
  quickAmounts,
} from "../../lib/money";
import { useApp, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Field, Label, tap } from "../../ui/components";
import { FormScreen, GradientButton, IconButton, PickerSheet, Segmented } from "../../ui/controls";
import { Money, useMoney } from "../../ui/Money";
import { DatePicker } from "./DatePicker";
import {
  type EntryForm,
  exceedsBalance,
  type FormKind,
  formFromEntry,
  isFormValid,
  toEntryInput,
} from "./entryForm";
import { type FinanceData, useCategoryName, useFinanceData, useSubmit } from "./hooks";
import { categoryIcon, walletIcon } from "./icons";

export function TransactionScreen({ id, initialKind }: { id?: string; initialKind?: FormKind }) {
  const data = useFinanceData();
  if (id) return <ExistingEntry id={id} data={data} />;
  if (!data.ready) return <FormScreen title="">{null}</FormScreen>;
  return <EntryEditor data={data} initialKind={initialKind ?? "expense"} />;
}

function ExistingEntry({ id, data }: { id: string; data: FinanceData }) {
  const entry = useQuery(getEntry, { id });
  if (!entry || !data.ready) return <FormScreen title="">{null}</FormScreen>;
  if (entry.kind === "adjustment") return <AdjustmentDetail entry={entry} data={data} />;
  return <EntryEditor data={data} entry={entry} initialKind="expense" />;
}

function useDeleteEntry(id: string | undefined) {
  const { t } = useTranslation();
  const { run } = useApp();
  const { submit, error } = useSubmit();
  const confirm = () =>
    Alert.alert(t("finance.deleteEntryTitle"), t("finance.deleteEntryBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: async () => {
          if (id && (await submit(() => run(deleteEntry, { id })))) router.back();
        },
      },
    ]);
  return { confirm, error };
}

function AdjustmentDetail({ entry, data }: { entry: LedgerEntry; data: FinanceData }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const removal = useDeleteEntry(entry.id);
  const account = data.accountById.get((entry.fromAccountId ?? entry.toAccountId) as string);
  return (
    <FormScreen
      title={t("entryKinds.adjustment")}
      right={
        <IconButton
          icon={Trash2}
          label={t("common.delete")}
          color={colors.accentCoral}
          onPress={removal.confirm}
        />
      }
    >
      <Card>
        <Label tone="secondary">{account?.name}</Label>
        <Money amount={entry.toAccountId ? entry.amount : -entry.amount} mask={false} />
        <Label tone="secondary" size={12}>
          {new Intl.DateTimeFormat(money.locale, { dateStyle: "medium", timeStyle: "short" }).format(
            entry.occurredAt,
          )}
        </Label>
        {entry.note ? <Label>{entry.note}</Label> : null}
      </Card>
      {removal.error && <Label tone="danger">{removal.error}</Label>}
    </FormScreen>
  );
}

function EntryEditor({
  data,
  entry,
  initialKind,
}: {
  data: FinanceData;
  entry?: LedgerEntry;
  initialKind: FormKind;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run, ai } = useApp();
  const money = useMoney();
  const categoryName = useCategoryName();
  const { busy, error, submit } = useSubmit();
  const removal = useDeleteEntry(entry?.id);

  const defaultCategory = (kind: FormKind) => data.categories.find((c) => c.kind === kind)?.id ?? null;
  const otherWallet = (id: string | null) => data.wallets.find((w) => w.id !== id)?.id ?? null;

  const [form, setForm] = useState<EntryForm>(() => {
    if (entry) return formFromEntry(entry);
    const accountId = data.wallets[0]?.id ?? null;
    return {
      kind: initialKind,
      amount: 0,
      accountId,
      destinationId: otherWallet(accountId),
      categoryId: defaultCategory(initialKind),
      merchant: "",
      note: "",
      occurredAt: Date.now(),
    };
  });
  const [keys, setKeys] = useState(() => minorToKeypad(form.amount, money.currency));
  const [picker, setPicker] = useState<"account" | "destination" | "category" | null>(null);
  const [details, setDetails] = useState(Boolean(entry));
  const [calendar, setCalendar] = useState(false);

  const update = (changes: Partial<EntryForm>) => setForm((current) => ({ ...current, ...changes }));
  const setAmount = (value: string) => {
    setKeys(value);
    update({ amount: keypadToMinor(value, money.currency) });
  };

  const account = form.accountId ? data.accountById.get(form.accountId) : undefined;
  const destination = form.destinationId ? data.accountById.get(form.destinationId) : undefined;
  const category = form.categoryId ? data.categoryById.get(form.categoryId) : undefined;
  const AccountIcon = walletIcon(account?.subtype);

  const save = async () => {
    const input = toEntryInput(form);
    const ok = await submit(() =>
      entry ? run(updateEntry, { ...input, id: entry.id }) : run(recordEntry, input),
    );
    if (ok) router.back();
  };

  const onSave = () => {
    if (account && exceedsBalance(form, account.balance, account.subtype === "credit_card", entry)) {
      Alert.alert(t("finance.lowBalanceTitle"), t("finance.lowBalanceBody", { name: account.name }), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("common.save"), onPress: () => void save() },
      ]);
      return;
    }
    void save();
  };

  const hasDecimals = currencyDigits(money.currency) > 0;
  const rows = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
    [hasDecimals ? "." : "000", "0", "back"],
  ];

  if (data.wallets.length === 0) {
    return (
      <FormScreen title={t("finance.logTransaction")}>
        <Label tone="secondary">{t("finance.empty")}</Label>
        <Button title={t("finance.addWallet")} onPress={() => router.replace("/wallet")} />
      </FormScreen>
    );
  }

  const walletOptions = data.wallets.map((wallet) => ({
    value: wallet.id,
    label: wallet.name,
    detail: money.masked(wallet.balance),
    icon: walletIcon(wallet.subtype),
  }));

  return (
    <FormScreen
      title={entry ? t("finance.editTransaction") : t("finance.logTransaction")}
      right={
        entry ? (
          <IconButton
            icon={Trash2}
            label={t("common.delete")}
            color={colors.accentCoral}
            onPress={removal.confirm}
          />
        ) : ai?.model ? (
          <IconButton
            icon={ScanLine}
            label={t("assistant.scanReceipt")}
            onPress={() => {
              router.back();
              router.navigate({ pathname: "/assistant", params: { scan: String(Date.now()) } });
            }}
          />
        ) : undefined
      }
      footer={
        <GradientButton
          title={
            form.amount > 0
              ? `${t("common.save")} • ${formatCompactMoney(form.amount, money.currency, money.locale)}`
              : t("common.save")
          }
          disabled={!isFormValid(form)}
          loading={busy}
          onPress={onSave}
        />
      }
    >
      <Segmented
        value={form.kind}
        onChange={(kind) =>
          update({
            kind,
            categoryId: defaultCategory(kind),
            destinationId: form.destinationId ?? otherWallet(form.accountId),
          })
        }
        options={(["expense", "income", "transfer"] as const).map((kind) => ({
          value: kind,
          label: t(`entryKinds.${kind}`),
        }))}
      />

      <View style={[styles.selector, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}>
        <Pressable accessibilityRole="button" style={styles.account} onPress={() => setPicker("account")}>
          <View style={[styles.accountIcon, { backgroundColor: colors.bgCardElevated }]}>
            <AccountIcon size={16} color={colors.accentIndigo} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Label weight="600" numberOfLines={1}>
              {account?.name ?? t("finance.selectWallet")}
            </Label>
            <Label tone="secondary" size={11} numberOfLines={1}>
              {t("finance.balance")}: {money.masked(account?.balance ?? 0)}
            </Label>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => setPicker(form.kind === "transfer" ? "destination" : "category")}
          style={[styles.pill, { backgroundColor: colors.bgPill }]}
        >
          <Label size={11} weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
            {form.kind === "transfer"
              ? `→ ${destination?.name ?? t("finance.destination")}`
              : categoryName(category)}
          </Label>
          <ChevronDown size={12} color={colors.textPrimary} />
        </Pressable>
      </View>

      <View style={{ gap: 6 }}>
        <View style={styles.between}>
          <Label tone="secondary" size={12} weight="500">
            {t("finance.amount")}
          </Label>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setDetails(!details)}>
            <Label tone="accent" size={11} weight="600">
              {details ? t("finance.hideDetails") : t("finance.showDetails")}
            </Label>
          </Pressable>
        </View>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={styles.amount}>
          <Text style={{ color: colors.textSecondary, fontSize: 30 }}>
            {currencySymbol(money.currency, money.locale)}{" "}
          </Text>
          <Text style={{ color: colors.textPrimary }}>{displayKeypad(keys, money.locale)}</Text>
        </Text>
        <View style={{ height: 1, backgroundColor: colors.borderSubtle }} />
        <TextInput
          value={form.note}
          onChangeText={(note) => update({ note })}
          placeholder={t("finance.notePlaceholder")}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t("finance.note")}
          maxLength={1000}
          style={{ color: colors.textPrimary, fontSize: 13, paddingVertical: 6 }}
        />
        {details && (
          <View style={{ gap: 10 }}>
            <Field
              value={form.merchant}
              onChangeText={(merchant) => update({ merchant })}
              placeholder={form.kind === "income" ? t("finance.source") : t("finance.merchant")}
              accessibilityLabel={form.kind === "income" ? t("finance.source") : t("finance.merchant")}
              maxLength={120}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => setCalendar(!calendar)}
              style={[
                styles.dateButton,
                { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle },
              ]}
            >
              <Calendar size={16} color={colors.textSecondary} />
              <Label weight="600">
                {new Intl.DateTimeFormat(money.locale, { dateStyle: "full" }).format(form.occurredAt)}
              </Label>
            </Pressable>
            {calendar && (
              <DatePicker
                value={form.occurredAt}
                onChange={(occurredAt) => {
                  update({ occurredAt });
                  setCalendar(false);
                }}
              />
            )}
          </View>
        )}
      </View>

      <View style={{ flexDirection: "row", gap: 8 }}>
        {quickAmounts(money.currency).map((amount) => {
          const selected = form.amount === amount;
          return (
            <Pressable
              key={amount}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => {
                tap();
                setAmount(minorToKeypad(amount, money.currency));
              }}
              style={[
                styles.quick,
                {
                  backgroundColor: selected ? colors.pillActiveBg : colors.bgCard,
                  borderColor: selected ? colors.pillActiveBg : colors.borderSubtle,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 12,
                  fontWeight: "700",
                  color: selected ? colors.pillActiveText : colors.textPrimary,
                }}
              >
                {formatCompactMoney(amount, money.currency, money.locale)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={{ gap: 10 }}>
        {rows.map((row) => (
          <View key={row.join()} style={{ flexDirection: "row", gap: 10 }}>
            {row.map((key) => (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={key === "back" ? t("common.delete") : key}
                onPress={() => {
                  tap();
                  setAmount(pressKey(keys, key, money.currency));
                }}
                onLongPress={key === "back" ? () => setAmount("") : undefined}
                style={({ pressed }) => [
                  styles.key,
                  {
                    backgroundColor: pressed ? colors.bgPill : colors.bgCard,
                    borderColor: colors.borderSubtle,
                  },
                ]}
              >
                {key === "back" ? (
                  <Delete size={20} color={colors.textPrimary} />
                ) : (
                  <Text style={{ fontSize: 18, fontWeight: "600", color: colors.textPrimary }}>
                    {key === "." ? decimalSeparator(money.locale) : key}
                  </Text>
                )}
              </Pressable>
            ))}
          </View>
        ))}
      </View>

      {(error || removal.error) && <Label tone="danger">{error ?? removal.error}</Label>}

      <PickerSheet
        visible={picker === "account"}
        title={t("finance.selectWallet")}
        options={walletOptions}
        value={form.accountId}
        onClose={() => setPicker(null)}
        onSelect={(accountId) =>
          update({
            accountId,
            destinationId: form.destinationId === accountId ? otherWallet(accountId) : form.destinationId,
          })
        }
      />
      <PickerSheet
        visible={picker === "destination"}
        title={t("finance.destination")}
        options={walletOptions.filter((option) => option.value !== form.accountId)}
        value={form.destinationId}
        onClose={() => setPicker(null)}
        onSelect={(destinationId) => update({ destinationId })}
      />
      <PickerSheet
        visible={picker === "category"}
        title={t("finance.category")}
        options={data.categories
          .filter((c) => c.kind === form.kind)
          .map((c) => ({ value: c.id, label: categoryName(c), icon: categoryIcon(c.icon) }))}
        value={form.categoryId}
        onClose={() => setPicker(null)}
        onSelect={(categoryId) => update({ categoryId })}
      />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  selector: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
  },
  account: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  accountIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    maxWidth: "45%",
  },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  amount: { fontSize: 38, fontWeight: "700", fontVariant: ["tabular-nums"] },
  dateButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
  },
  quick: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  key: {
    flex: 1,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
