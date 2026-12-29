import { type ActionOutput, listDebts } from "@saporb/core";
import { router } from "expo-router";
import { ChevronRight, HandCoins, Plus } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Label, Section } from "../../ui/components";
import { EmptyState, FormScreen, IconButton, ProgressBar } from "../../ui/controls";
import { Money, useMoney } from "../../ui/Money";
import { growthStyles, PillButton } from "../growth/components";
import { progressOf } from "../growth/helpers";
import { useDateFormat } from "../growth/hooks";
import { openAsset, openMove } from "./AssetsTab";

type Debt = ActionOutput<typeof listDebts>["debts"][number];

export function DebtsLink() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const debts = useQuery(listDebts, { includeSettled: false });
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push("/debts")}>
      <Card style={[growthStyles.row, { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18 }]}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.bgCardElevated,
          }}
        >
          <HandCoins size={17} color={colors.accentCoral} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Label size={13} weight="600">
            {t("debts.title")}
          </Label>
          <Label tone="secondary" size={11} numberOfLines={1}>
            {t("debts.summary", {
              lent: money.compact(debts?.lent ?? 0),
              borrowed: money.compact(debts?.borrowed ?? 0),
            })}
          </Label>
        </View>
        <ChevronRight size={16} color={colors.textMuted} />
      </Card>
    </Pressable>
  );
}

export function DebtsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const result = useQuery(listDebts, {});
  const open = result?.debts.filter((debt) => !debt.settled) ?? [];
  const settled = result?.debts.filter((debt) => debt.settled) ?? [];
  return (
    <FormScreen
      title={t("debts.title")}
      right={
        <IconButton
          icon={Plus}
          accent
          label={t("assets.new.debt")}
          onPress={() => router.push({ pathname: "/asset-form", params: { kind: "debt" } })}
        />
      }
    >
      <View style={{ flexDirection: "row", gap: 10 }}>
        {(["lent", "borrowed"] as const).map((type) => (
          <Card key={type} style={{ flex: 1, padding: 14, gap: 6 }}>
            <Label tone="secondary" size={11} weight="600">
              {t(`debts.totals.${type}`)}
            </Label>
            <Money
              amount={result?.[type] ?? 0}
              size={18}
              color={type === "lent" ? colors.accentMint : colors.accentCoral}
            />
          </Card>
        ))}
      </View>
      {result && open.length === 0 && (
        <EmptyState icon={HandCoins} title={t("debts.empty")} body={t("debts.emptyBody")} />
      )}
      {open.map((debt) => (
        <DebtCard key={debt.id} debt={debt} />
      ))}
      {settled.length > 0 && (
        <Section title={t("debts.settled")}>
          {settled.map((debt) => (
            <DebtCard key={debt.id} debt={debt} />
          ))}
        </Section>
      )}
    </FormScreen>
  );
}

function DebtCard({ debt }: { debt: Debt }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const format = useDateFormat();
  const accent = debt.type === "lent" ? colors.accentMint : colors.accentCoral;
  const started = new Intl.DateTimeFormat(money.locale, { dateStyle: "medium" }).format(debt.startedAt);
  return (
    <Pressable accessibilityRole="button" onPress={() => openAsset(debt.id)}>
      <Card style={[growthStyles.card, !debt.settled && { borderColor: `${accent}52` }]}>
        <View style={growthStyles.between}>
          <View style={{ flex: 1, gap: 2 }}>
            <Label size={14} weight="700" numberOfLines={1} tone={debt.settled ? "secondary" : "primary"}>
              {debt.name}
            </Label>
            <Label tone="secondary" size={11} numberOfLines={1}>
              {t(`debts.types.${debt.type}`)} • {money.masked(debt.original)} •{" "}
              {debt.dueDate && !debt.settled ? t("debts.dueOn", { date: format(debt.dueDate) }) : started}
            </Label>
          </View>
          <Label size={13} weight="700" style={{ color: debt.settled ? colors.accentMint : accent }}>
            {debt.settled ? t("debts.settledOne") : money.masked(debt.remaining)}
          </Label>
        </View>
        {!debt.settled && (
          <>
            <ProgressBar value={progressOf(debt.paid, debt.original)} color={accent} height={6} />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <PillButton
                flex
                variant="primary"
                title={t("debts.repay")}
                onPress={() => openMove(debt.id, "repay")}
              />
              <PillButton
                flex
                variant="elevated"
                title={t("assets.history")}
                onPress={() => openAsset(debt.id)}
              />
            </View>
          </>
        )}
      </Card>
    </Pressable>
  );
}
