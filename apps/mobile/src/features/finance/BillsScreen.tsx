import { BILL_FREQUENCIES, type BillFrequency } from "@saporb/contracts";
import {
  type ActionOutput,
  createBill,
  deleteBill,
  getDeviceSetting,
  listBillPayments,
  listBills,
  payBill,
  setDeviceSetting,
  skipBill,
  updateBill,
} from "@saporb/core";
import { router } from "expo-router";
import { Bell, CalendarClock, ChevronRight, Plus, Repeat, Trash2, Zap } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, View } from "react-native";
import { requestReminders } from "../../data/notifications";
import { minorToField } from "../../lib/money";
import { useApp, useQuery } from "../../state/AppProvider";
import { useLock } from "../../state/LockProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Chip, ChipRow, Field, Label, Section } from "../../ui/components";
import { EmptyState, FormScreen, GradientButton, IconButton, Segmented } from "../../ui/controls";
import { Money, useMoney } from "../../ui/Money";
import { growthStyles, PillButton } from "../growth/components";
import { useConfirmDelete, useDateFormat, useQuickAction, useToday } from "../growth/hooks";
import { SettingsRow } from "../settings/SettingsRow";
import { EntryRow } from "./EntryRow";
import { readReminderHour } from "./FinanceAutomation";
import { DateField, ExpenseCategoryField, WalletField } from "./fields";
import { type FinanceData, useFinanceData, useSubmit } from "./hooks";
import { MoneyField, readMoneyField } from "./MoneyField";

type BillItem = ActionOutput<typeof listBills>["bills"][number];

function useDueLabel() {
  const { t } = useTranslation();
  return (days: number) =>
    days < 0
      ? t("bills.overdue", { count: -days })
      : days === 0
        ? t("plans.dueToday")
        : t("bills.dueIn", { count: days });
}

function usePayBill() {
  const { t } = useTranslation();
  const { run } = useApp();
  const money = useMoney();
  const quick = useQuickAction();
  return (bill: BillItem) =>
    Alert.alert(
      t("bills.payTitle", { name: bill.name }),
      t("bills.payBody", { amount: money.format(bill.amount) }),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("bills.skip"), onPress: () => quick(() => run(skipBill, { id: bill.id })) },
        { text: t("bills.pay"), onPress: () => quick(() => run(payBill, { id: bill.id })) },
      ],
    );
}

function useReminderPermission() {
  const { t } = useTranslation();
  const { withoutLocking } = useLock();
  return async () => {
    const granted = await withoutLocking(() => requestReminders(t("bills.reminders")));
    if (!granted) Alert.alert(t("bills.reminders"), t("bills.permissionDenied"));
    return granted;
  };
}

function BillRow({ bill }: { bill: BillItem }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const due = useDueLabel();
  const pay = usePayBill();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: "/bill", params: { id: bill.id } })}
    >
      <Card style={[growthStyles.row, { padding: 14, borderRadius: 18 }]}>
        <CalendarClock
          size={18}
          color={bill.daysUntilDue <= 3 && bill.active ? colors.accentCoral : colors.accentIndigo}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <Label size={13} weight="700" numberOfLines={1}>
            {bill.name}
          </Label>
          <Label
            tone={bill.active && bill.daysUntilDue < 0 ? "danger" : "secondary"}
            size={11}
            numberOfLines={1}
          >
            {bill.active
              ? `${due(bill.daysUntilDue)} • ${t(`bills.frequencies.${bill.frequency}`)}`
              : t("bills.paused")}
            {bill.autoPay ? ` • ${t("bills.auto")}` : ""}
          </Label>
        </View>
        <View style={{ alignItems: "flex-end", gap: 4 }}>
          <Label size={13} weight="700">
            {money.masked(bill.amount)}
          </Label>
          {bill.active && (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => pay(bill)}>
              <Label tone="accent" size={11} weight="700">
                {t("bills.pay")}
              </Label>
            </Pressable>
          )}
        </View>
      </Card>
    </Pressable>
  );
}

export function BillsPreview() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const result = useQuery(listBills, {});
  if (!result) return null;
  const upcoming = result.bills.filter((bill) => bill.active).slice(0, 3);
  return (
    <>
      <View style={[growthStyles.between, { marginTop: 8 }]}>
        <Label weight="700">{t("bills.title")}</Label>
        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => router.push("/bills")}>
          <Label tone="accent" size={12} weight="600">
            {t("home.seeAll")}
          </Label>
        </Pressable>
      </View>
      {upcoming.length === 0 ? (
        <Pressable accessibilityRole="button" onPress={() => router.push("/bills")}>
          <Card style={[growthStyles.row, { padding: 14, borderRadius: 18 }]}>
            <Repeat size={18} color={colors.accentLimeInk} />
            <View style={{ flex: 1, gap: 2 }}>
              <Label size={13} weight="700">
                {t("bills.empty")}
              </Label>
              <Label tone="secondary" size={11}>
                {t("bills.emptyBody")}
              </Label>
            </View>
            <ChevronRight size={16} color={colors.textMuted} />
          </Card>
        </Pressable>
      ) : (
        upcoming.map((bill) => <BillRow key={bill.id} bill={bill} />)
      )}
    </>
  );
}

export function BillsScreen() {
  const { t } = useTranslation();
  const { run } = useApp();
  const money = useMoney();
  const result = useQuery(listBills, {});
  const stored = useQuery(getDeviceSetting, { key: "daily_reminder" });
  const hour = readReminderHour(stored);
  const permission = useReminderPermission();
  const setHour = async (next: number | null) => {
    if (next !== null && !(await permission())) return;
    await run(setDeviceSetting, { key: "daily_reminder", value: next === null ? "" : String(next) });
  };

  return (
    <FormScreen
      title={t("bills.title")}
      right={<IconButton icon={Plus} accent label={t("bills.new")} onPress={() => router.push("/bill")} />}
    >
      <Card>
        <Label tone="secondary" size={12}>
          {t("bills.monthlyTotal")}
        </Label>
        <Money amount={result?.monthlyTotal ?? 0} />
        <Label tone="secondary" size={12}>
          {t("bills.dueSoon", { amount: money.masked(result?.dueSoon ?? 0) })}
        </Label>
      </Card>
      {result?.bills.length === 0 && (
        <EmptyState
          icon={Repeat}
          title={t("bills.empty")}
          body={t("bills.emptyBody")}
          action={<Button title={t("bills.new")} onPress={() => router.push("/bill")} />}
        />
      )}
      {result?.bills.map((bill) => (
        <BillRow key={bill.id} bill={bill} />
      ))}
      <Section title={t("bills.reminders")}>
        <Card>
          <SettingsRow
            icon={Bell}
            title={t("bills.daily")}
            detail={t("bills.dailyDetail")}
            toggle={{ value: hour !== null, onChange: (on) => void setHour(on ? 20 : null) }}
          />
          {hour !== null && (
            <ChipRow>
              {[18, 19, 20, 21].map((value) => (
                <Chip
                  key={value}
                  label={`${value}:00`}
                  selected={hour === value}
                  onPress={() => void setHour(value)}
                />
              ))}
            </ChipRow>
          )}
        </Card>
      </Section>
    </FormScreen>
  );
}

export function BillScreen({ id }: { id?: string }) {
  const data = useFinanceData();
  const result = useQuery(listBills, {});
  const bill = id ? result?.bills.find((item) => item.id === id) : undefined;
  if (!data.ready || (id && !bill)) return <FormScreen title="">{null}</FormScreen>;
  return <BillForm data={data} bill={bill} />;
}

function BillForm({ data, bill }: { data: FinanceData; bill?: BillItem }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const money = useMoney();
  const today = useToday();
  const format = useDateFormat();
  const confirmDelete = useConfirmDelete();
  const permission = useReminderPermission();
  const { busy, error, submit } = useSubmit();
  const defaultCategory =
    data.categories.find((category) => category.key === "bills")?.id ??
    data.categories.find((category) => category.kind === "expense")?.id ??
    null;
  const [name, setName] = useState(bill?.name ?? "");
  const [amount, setAmount] = useState(() =>
    bill ? minorToField(bill.amount, money.currency, money.locale) : "",
  );
  const [accountId, setAccountId] = useState<string | null>(bill?.accountId ?? data.wallets[0]?.id ?? null);
  const [categoryId, setCategoryId] = useState<string | null>(bill ? bill.categoryId : defaultCategory);
  const [frequency, setFrequency] = useState<BillFrequency>(bill?.frequency ?? "monthly");
  const [dueDate, setDueDate] = useState(bill?.nextDue ?? today);
  const [autoPay, setAutoPay] = useState(bill?.autoPay ?? false);
  const [remind, setRemind] = useState(bill?.remind ?? true);
  const [active, setActive] = useState(bill?.active ?? true);
  const value = readMoneyField(amount, money.currency);
  const valid = name.trim().length > 0 && (value ?? 0) > 0 && accountId !== null;

  const save = async () => {
    if (!value || !accountId) return;
    const allowed = remind && !bill?.remind ? await permission() : remind;
    const fields = { name, amount: value, accountId, categoryId, frequency, autoPay, remind: allowed };
    const ok = await submit(() =>
      bill
        ? run(updateBill, {
            id: bill.id,
            ...fields,
            active,
            ...(dueDate !== bill.nextDue ? { dueDate } : {}),
          })
        : run(createBill, { ...fields, dueDate }),
    );
    if (ok) router.back();
  };

  return (
    <FormScreen
      title={bill ? t("bills.edit") : t("bills.new")}
      right={
        bill ? (
          <IconButton
            icon={Trash2}
            label={t("common.delete")}
            color={colors.accentCoral}
            onPress={() =>
              confirmDelete(bill.name, async () => {
                if (await submit(() => run(deleteBill, { id: bill.id }))) router.back();
              })
            }
          />
        ) : undefined
      }
      footer={
        <GradientButton
          title={t("common.save")}
          disabled={!valid}
          loading={busy}
          onPress={() => void save()}
        />
      }
    >
      <Field
        value={name}
        onChangeText={setName}
        placeholder={t("bills.placeholder")}
        accessibilityLabel={t("bills.placeholder")}
        maxLength={60}
        autoFocus={!bill}
      />
      <Section title={t("finance.amount")}>
        <MoneyField value={amount} onChangeText={setAmount} accessibilityLabel={t("finance.amount")} />
      </Section>
      <Section title={t("bills.repeats")}>
        <Segmented
          value={frequency}
          onChange={setFrequency}
          options={BILL_FREQUENCIES.map((item) => ({ value: item, label: t(`bills.frequencies.${item}`) }))}
        />
      </Section>
      <DateField title={t("bills.nextDue")} value={dueDate} onChange={(next) => next && setDueDate(next)} />
      <WalletField title={t("assets.fromWallet")} data={data} value={accountId} onChange={setAccountId} />
      <ExpenseCategoryField data={data} value={categoryId} onChange={setCategoryId} />
      <Card style={{ gap: 16 }}>
        <SettingsRow
          icon={Zap}
          title={t("bills.autoPay")}
          detail={t("bills.autoPayBody")}
          toggle={{ value: autoPay, onChange: setAutoPay }}
        />
        <SettingsRow
          icon={Bell}
          title={t("bills.remind")}
          detail={t("bills.remindBody")}
          toggle={{ value: remind, onChange: setRemind }}
        />
        {bill && (
          <SettingsRow
            icon={Repeat}
            title={t("bills.active")}
            toggle={{ value: active, onChange: setActive }}
          />
        )}
      </Card>
      {error && <Label tone="danger">{error}</Label>}
      {bill && (
        <>
          <PillButton
            variant="soft"
            title={t("bills.payNow", { date: format(bill.nextDue) })}
            onPress={async () => {
              if (
                await submit(() =>
                  run(payBill, {
                    id: bill.id,
                    amount: value || bill.amount,
                    accountId: accountId ?? bill.accountId,
                  }),
                )
              ) {
                router.back();
              }
            }}
          />
          <Payments id={bill.id} data={data} />
        </>
      )}
    </FormScreen>
  );
}

function Payments({ id, data }: { id: string; data: FinanceData }) {
  const { t } = useTranslation();
  const payments = useQuery(listBillPayments, { id });
  if (!payments?.length) return null;
  return (
    <Section title={t("bills.payments")}>
      <View style={{ gap: 8 }}>
        {payments.map((entry) => (
          <EntryRow key={entry.id} entry={entry} data={data} />
        ))}
      </View>
    </Section>
  );
}
