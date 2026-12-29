import { ChevronDown } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Chip, ChipRow, Label, Section } from "../../ui/components";
import { PickerSheet } from "../../ui/controls";
import { useMoney } from "../../ui/Money";
import { keyFromLocal, localDate } from "../growth/helpers";
import { useDateFormat, useToday } from "../growth/hooks";
import { DatePicker } from "./DatePicker";
import { type FinanceData, useCategoryName } from "./hooks";
import { categoryIcon, walletIcon } from "./icons";

function Select({ label, detail, onPress }: { label: string; detail?: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <Card style={styles.select}>
        <View style={{ flex: 1, gap: 2 }}>
          <Label weight="600" numberOfLines={1}>
            {label}
          </Label>
          {detail ? (
            <Label tone="secondary" size={11}>
              {detail}
            </Label>
          ) : null}
        </View>
        <ChevronDown size={16} color={colors.textSecondary} />
      </Card>
    </Pressable>
  );
}

export function WalletField({
  title,
  data,
  value,
  onChange,
  noneLabel,
}: {
  title: string;
  data: FinanceData;
  value: string | null;
  onChange: (id: string | null) => void;
  noneLabel?: string;
}) {
  const { t } = useTranslation();
  const money = useMoney();
  const [open, setOpen] = useState(false);
  const wallet = value ? data.accountById.get(value) : undefined;
  return (
    <Section title={title}>
      <Select
        label={wallet?.name ?? noneLabel ?? t("finance.selectWallet")}
        detail={wallet ? `${t("finance.balance")}: ${money.masked(wallet.balance)}` : undefined}
        onPress={() => setOpen(true)}
      />
      <PickerSheet
        visible={open}
        title={title}
        value={value ?? ""}
        options={[
          ...data.wallets.map((item) => ({
            value: item.id,
            label: item.name,
            detail: money.masked(item.balance),
            icon: walletIcon(item.subtype),
          })),
          ...(noneLabel ? [{ value: "", label: noneLabel }] : []),
        ]}
        onSelect={(id) => onChange(id || null)}
        onClose={() => setOpen(false)}
      />
    </Section>
  );
}

export function ExpenseCategoryField({
  data,
  value,
  onChange,
}: {
  data: FinanceData;
  value: string | null;
  onChange: (id: string) => void;
}) {
  const { t } = useTranslation();
  const name = useCategoryName();
  const [open, setOpen] = useState(false);
  return (
    <Section title={t("growth.category")}>
      <Select label={name(value ? data.categoryById.get(value) : undefined)} onPress={() => setOpen(true)} />
      <PickerSheet
        visible={open}
        title={t("growth.category")}
        value={value}
        options={data.categories
          .filter((category) => category.kind === "expense")
          .map((category) => ({
            value: category.id,
            label: name(category),
            icon: categoryIcon(category.icon),
          }))}
        onSelect={onChange}
        onClose={() => setOpen(false)}
      />
    </Section>
  );
}

export function DateField({
  title,
  value,
  onChange,
  optional,
}: {
  title: string;
  value: string | null;
  onChange: (value: string | null) => void;
  optional?: boolean;
}) {
  const { t } = useTranslation();
  const format = useDateFormat();
  const today = useToday();
  const [open, setOpen] = useState(false);
  return (
    <Section title={title}>
      <Select label={value ? format(value) : t("assets.noDate")} onPress={() => setOpen(!open)} />
      {open && (
        <>
          <DatePicker
            value={localDate(value ?? today).getTime()}
            onChange={(next) => {
              onChange(keyFromLocal(next));
              setOpen(false);
            }}
          />
          {optional && value && (
            <ChipRow>
              <Chip
                label={t("assets.clearDate")}
                selected={false}
                onPress={() => {
                  onChange(null);
                  setOpen(false);
                }}
              />
            </ChipRow>
          )}
        </>
      )}
    </Section>
  );
}

/** A timestamp on the chosen day, keeping the current time of day. */
export function timestampOn(key: string): number {
  const now = new Date();
  const date = localDate(key);
  date.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), 0);
  return date.getTime();
}

export function formatPercent(ratio: number): string {
  const value = ratio * 100;
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}

const styles = StyleSheet.create({
  select: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 16 },
});
