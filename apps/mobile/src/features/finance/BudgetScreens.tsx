import type { Budget } from "@saporb/contracts";
import { createBudget, deleteBudget, listBudgets, setCategoryLimits, updateBudget } from "@saporb/core";
import { router } from "expo-router";
import { Trash2 } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";
import { minorToField } from "../../lib/money";
import { useApp, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Field, Label, Section } from "../../ui/components";
import { FormScreen, GradientButton, IconButton } from "../../ui/controls";
import { useMoney } from "../../ui/Money";
import { useCategoryName, useFinanceData, useSubmit } from "./hooks";
import { categoryIcon } from "./icons";
import { MoneyField, readMoneyField } from "./MoneyField";

export function BudgetScreen({ id }: { id?: string }) {
  const budgets = useQuery(listBudgets, {});
  if (!budgets) return <FormScreen title="">{null}</FormScreen>;
  return <BudgetForm budget={budgets.budgets.find((item) => item.id === id)} />;
}

function BudgetForm({ budget }: { budget?: Budget }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const money = useMoney();
  const { busy, error, submit } = useSubmit();
  const [name, setName] = useState(budget?.name ?? "");
  const [limit, setLimit] = useState(() =>
    minorToField(budget?.monthlyLimit ?? 0, money.currency, money.locale),
  );
  const [note, setNote] = useState(budget?.note ?? "");
  const monthlyLimit = readMoneyField(limit, money.currency) ?? 0;

  const save = async () => {
    const input = { name, monthlyLimit, note };
    const ok = await submit(() =>
      budget ? run(updateBudget, { ...input, id: budget.id }) : run(createBudget, input),
    );
    if (ok) router.back();
  };

  const remove = () =>
    budget &&
    Alert.alert(t("finance.deleteBudget"), budget.name, [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: async () => {
          if (await submit(() => run(deleteBudget, { id: budget.id }))) router.back();
        },
      },
    ]);

  return (
    <FormScreen
      title={budget ? t("finance.editBudget") : t("finance.newBudget")}
      right={
        budget ? (
          <IconButton icon={Trash2} label={t("common.delete")} color={colors.accentCoral} onPress={remove} />
        ) : undefined
      }
      footer={
        <GradientButton
          title={t("common.save")}
          disabled={!name.trim() || monthlyLimit <= 0}
          loading={busy}
          onPress={() => void save()}
        />
      }
    >
      <Section title={t("finance.budgetName")}>
        <Field
          value={name}
          onChangeText={setName}
          placeholder={t("finance.budgetPlaceholder")}
          accessibilityLabel={t("finance.budgetName")}
          maxLength={60}
        />
      </Section>
      <Section title={t("finance.monthlyLimit")}>
        <MoneyField value={limit} onChangeText={setLimit} accessibilityLabel={t("finance.monthlyLimit")} />
      </Section>
      <Section title={t("finance.note")}>
        <Field
          value={note}
          onChangeText={setNote}
          accessibilityLabel={t("finance.note")}
          maxLength={500}
          multiline
        />
      </Section>
      {error && <Label tone="danger">{error}</Label>}
    </FormScreen>
  );
}

export function LimitsScreen() {
  const data = useFinanceData();
  const budgets = useQuery(listBudgets, {});
  if (!data.ready || !budgets) return <FormScreen title="">{null}</FormScreen>;
  return (
    <LimitsForm
      categories={data.categories.filter((c) => c.kind === "expense")}
      initial={new Map(budgets.limits.map((limit) => [limit.categoryId, limit.monthlyLimit]))}
    />
  );
}

function LimitsForm({
  categories,
  initial,
}: {
  categories: ReturnType<typeof useFinanceData>["categories"];
  initial: Map<string, number>;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const money = useMoney();
  const categoryName = useCategoryName();
  const { busy, error, submit } = useSubmit();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      categories.map((c) => [c.id, minorToField(initial.get(c.id) ?? 0, money.currency, money.locale)]),
    ),
  );

  const limits = categories.map((c) => ({
    categoryId: c.id,
    monthlyLimit: readMoneyField(values[c.id] ?? "", money.currency),
  }));
  const valid = limits.every((limit) => limit.monthlyLimit !== null);

  const save = async () => {
    const changed = limits
      .map((limit) => ({ categoryId: limit.categoryId, monthlyLimit: limit.monthlyLimit ?? 0 }))
      .filter((limit) => limit.monthlyLimit !== (initial.get(limit.categoryId) ?? 0));
    if (changed.length === 0) return router.back();
    if (await submit(() => run(setCategoryLimits, { limits: changed }))) router.back();
  };

  return (
    <FormScreen
      title={t("finance.categoryLimits")}
      footer={
        <GradientButton
          title={t("common.save")}
          disabled={!valid}
          loading={busy}
          onPress={() => void save()}
        />
      }
    >
      <Label tone="secondary" size={12}>
        {t("finance.limitsHint")}
      </Label>
      {categories.map((category) => {
        const Icon = categoryIcon(category.icon);
        const name = categoryName(category);
        return (
          <View key={category.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Icon size={18} color={colors.textSecondary} />
            <Label weight="600" style={{ flex: 1 }} numberOfLines={1}>
              {name}
            </Label>
            <View style={{ width: 170 }}>
              <MoneyField
                value={values[category.id] ?? ""}
                onChangeText={(value) => setValues((current) => ({ ...current, [category.id]: value }))}
                accessibilityLabel={name}
              />
            </View>
          </View>
        );
      })}
      {error && <Label tone="danger">{error}</Label>}
    </FormScreen>
  );
}
