import { router } from "expo-router";
import { BookOpen, Circle, CircleCheck, Sparkles, Target } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Label } from "../../ui/components";
import { EmptyState, ProgressBar } from "../../ui/controls";
import { CreateRow, growthStyles, PillButton, StatCard } from "./components";
import { progressOf } from "./helpers";
import { useAskAssistant } from "./hooks";
import { type Plan, type PlanKind, planModule, usePlans } from "./plans";

export function useDaysLeft() {
  const { t } = useTranslation();
  return (days: number) =>
    days > 0
      ? t("plans.daysLeft", { count: days })
      : days === 0
        ? t("plans.dueToday")
        : t("plans.overdue", { count: -days });
}

export function useDiscussPlan(kind: PlanKind) {
  const { t } = useTranslation();
  const ask = useAskAssistant();
  return (plan: Plan) =>
    void ask(
      planModule(kind),
      t(`plans.${kind}.discussPrompt`, { title: plan.title }),
      `${kind === "learning" ? "learning subject" : "mission"} "${plan.title}" with id ${plan.id}`,
    );
}

export function PlansTab({ kind }: { kind: PlanKind }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const plans = usePlans(kind);
  const total = plans?.reduce((sum, plan) => sum + plan.steps.length, 0) ?? 0;
  const done = plans?.reduce((sum, plan) => sum + plan.completed, 0) ?? 0;
  const finished =
    plans?.filter((plan) => plan.steps.length > 0 && plan.completed === plan.steps.length).length ?? 0;

  return (
    <>
      <CreateRow
        onManual={() => router.push({ pathname: "/plan-form", params: { kind } })}
        onAi={() => router.push({ pathname: "/ai-plan", params: { kind } })}
      />
      {plans && plans.length > 0 && (
        <View style={growthStyles.row}>
          <StatCard value={plans.length} label={t(`plans.${kind}.count`)} color={colors.accentIndigo} />
          <StatCard value={total} label={t(`plans.${kind}.steps`)} color={colors.accentLimeInk} />
          <StatCard
            value={kind === "learning" ? done : finished}
            label={t("growth.done")}
            color={colors.accentMint}
          />
        </View>
      )}
      {plans?.length === 0 && (
        <EmptyState
          icon={kind === "learning" ? BookOpen : Target}
          title={t(`plans.${kind}.emptyTitle`)}
          body={t(`plans.${kind}.emptyBody`)}
        />
      )}
      {plans?.map((plan) => (
        <PlanCard key={plan.id} kind={kind} plan={plan} />
      ))}
    </>
  );
}

function PlanCard({ kind, plan }: { kind: PlanKind; plan: Plan }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const daysLeft = useDaysLeft();
  const discuss = useDiscussPlan(kind);
  const progress = progressOf(plan.completed, plan.steps.length);
  const percent = Math.round(progress * 100);
  const learning = kind === "learning";
  const accent = !learning && progress >= 0.5 ? colors.accentMint : colors.accentIndigo;
  const open = () => router.push({ pathname: "/plan", params: { kind, id: plan.id } });
  const preview = [
    ...plan.steps.filter((step) => !step.completed),
    ...plan.steps.filter((step) => step.completed),
  ].slice(0, 2);

  return (
    <Pressable accessibilityRole="button" onPress={open}>
      <Card style={[growthStyles.card, learning && { borderColor: `${colors.accentIndigo}47` }]}>
        <View style={growthStyles.between}>
          <Label size={14} weight="700" numberOfLines={1} style={{ flex: 1 }}>
            {plan.title}
          </Label>
          <Label size={learning ? 11 : 13} weight="700" style={{ color: accent }}>
            {learning ? `${plan.completed}/${plan.steps.length} (${percent}%)` : `${percent}%`}
          </Label>
        </View>
        <ProgressBar value={progress} color={accent} height={6} />
        {learning ? (
          <>
            {preview.map((step) => (
              <View key={step.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                {step.completed ? (
                  <CircleCheck size={14} color={colors.accentMint} />
                ) : (
                  <Circle size={14} color={colors.textMuted} />
                )}
                <Label
                  size={11}
                  weight={step.completed ? "400" : "500"}
                  tone={step.completed ? "secondary" : "primary"}
                  numberOfLines={1}
                  style={{ flex: 1 }}
                >
                  {step.title}
                </Label>
              </View>
            ))}
            <View style={{ flexDirection: "row", gap: 8 }}>
              <PillButton
                flex
                icon={Sparkles}
                variant="elevated"
                title={t("plans.learning.discuss")}
                onPress={() => discuss(plan)}
              />
              <PillButton flex variant="elevated" title={t("plans.learning.open")} onPress={open} />
            </View>
          </>
        ) : (
          <Label tone="secondary" size={11} numberOfLines={1}>
            {t("plans.mission.progress", { done: plan.completed, total: plan.steps.length })} •{" "}
            {daysLeft(plan.daysLeft ?? 0)}
          </Label>
        )}
      </Card>
    </Pressable>
  );
}
