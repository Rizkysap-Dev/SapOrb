import {
  type Generator,
  generateLearningPlan,
  generateMissionPlan,
  generateSchedule,
  generateSteps,
  generateWeeklyTemplate,
  listAgenda,
  listMissions,
  listSubjects,
  planWeek,
  replaceTemplates,
} from "@saporb/core";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";
import { useApp, useProfile } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Label, Section } from "../../ui/components";
import { FormScreen, GradientButton } from "../../ui/controls";
import { useSubmit } from "../finance/hooks";
import { useWeekdayName } from "./AgendaItemScreen";
import { TextArea } from "./components";
import { addMonthsToKey } from "./helpers";
import { useDateFormat, useGenerator, useToday } from "./hooks";
import { usePlanActions } from "./plans";

export const AI_PLAN_KINDS = ["learning", "mission", "schedule", "template"] as const;
export type AiPlanKind = (typeof AI_PLAN_KINDS)[number];

interface Draft {
  title?: string;
  description?: string;
  items: { title: string; detail?: string }[];
  apply: () => Promise<void>;
}

export function AiPlanScreen({ kind, id, date }: { kind: AiPlanKind; id?: string; date?: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const profile = useProfile();
  const today = useToday();
  const format = useDateFormat();
  const weekdayName = useWeekdayName();
  const generator = useGenerator();
  const { busy, error, submit } = useSubmit();
  const learning = usePlanActions("learning");
  const mission = usePlanActions("mission");
  const [prompt, setPrompt] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const day = date ?? today;
  const steps = id !== undefined && (kind === "learning" || kind === "mission");
  const variant = steps ? "steps" : kind;

  const build = async (ai: Generator): Promise<Draft> => {
    if (steps) {
      const actions = kind === "learning" ? learning : mission;
      let context: string;
      if (kind === "learning") {
        const [subject] = await run(listSubjects, { id });
        context = JSON.stringify({
          subject: subject?.name,
          description: subject?.description,
          existing: subject?.modules.map((module) => module.title),
        });
      } else {
        const [goal] = await run(listMissions, { id });
        context = JSON.stringify({
          mission: goal?.title,
          description: goal?.description,
          deadline: goal?.deadline,
          existing: goal?.steps.map((step) => step.title),
        });
      }
      const items = await generateSteps(ai, kind, `${context}\n${prompt}`);
      return {
        items: items.map((item) => ({ title: item.title, detail: item.notes })),
        apply: async () => {
          await actions.addSteps(id, items);
          router.back();
        },
      };
    }
    if (kind === "learning") {
      const plan = await generateLearningPlan(ai, prompt);
      return {
        title: plan.name,
        description: plan.description,
        items: plan.modules.map((item) => ({ title: item.title, detail: item.notes })),
        apply: async () => {
          const created = await learning.create(
            { title: plan.name, description: plan.description, category: "personal", deadline: today },
            plan.modules,
          );
          router.replace({ pathname: "/plan", params: { kind, id: created } });
        },
      };
    }
    if (kind === "mission") {
      const plan = await generateMissionPlan(ai, prompt, today);
      const deadline = addMonthsToKey(today, plan.months);
      return {
        title: plan.title,
        description: `${plan.description}\n${t("plans.deadline")}: ${format(deadline)}`.trim(),
        items: plan.steps.map((item) => ({ title: item.title, detail: item.notes })),
        apply: async () => {
          const created = await mission.create(
            { title: plan.title, description: plan.description, category: plan.category, deadline },
            plan.steps,
          );
          router.replace({ pathname: "/plan", params: { kind, id: created } });
        },
      };
    }
    if (kind === "schedule") {
      const existing = await run(listAgenda, { from: day, to: day });
      const context = `Date: ${day}. Already scheduled: ${JSON.stringify(
        existing.map(({ title, startTime, endTime }) => ({ title, startTime, endTime })),
      )}`;
      const schedule = await generateSchedule(ai, prompt, context);
      return {
        description: schedule.explanation,
        items: schedule.items.map((item) => ({
          title: item.title,
          detail: `${item.startTime}–${item.endTime}`,
        })),
        apply: async () => {
          await run(planWeek, { items: schedule.items.map((item) => ({ ...item, date: day })) });
          router.back();
        },
      };
    }
    const items = (await generateWeeklyTemplate(ai, prompt)).sort(
      (a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime),
    );
    return {
      description: t("aiPlan.template.replace"),
      items: items.map((item) => ({
        title: item.title,
        detail: `${weekdayName(item.weekday)} • ${item.startTime}–${item.endTime}`,
      })),
      apply: async () => {
        await run(replaceTemplates, { items });
        router.back();
      },
    };
  };

  const generate = async () => {
    setDraft(null);
    setDraft(await generator.generate(build));
  };

  return (
    <FormScreen
      title={t(`aiPlan.${variant}.title`)}
      footer={
        draft ? (
          <View style={{ gap: 10 }}>
            <GradientButton
              title={t("aiPlan.apply")}
              loading={busy}
              onPress={() => void submit(draft.apply)}
            />
            <Button variant="secondary" title={t("aiPlan.regenerate")} onPress={() => void generate()} />
          </View>
        ) : generator.ready ? (
          <GradientButton
            title={t("aiPlan.generate")}
            disabled={!steps && !prompt.trim()}
            loading={generator.busy}
            onPress={() => void generate()}
          />
        ) : (
          <GradientButton title={t("assistant.connect")} onPress={() => router.push("/ai-settings")} />
        )
      }
    >
      <Label tone="secondary" size={13} style={{ lineHeight: 19 }}>
        {generator.ready
          ? t(`aiPlan.${variant}.body`, { name: profile.assistantName })
          : t("assistant.connectBody")}
      </Label>
      {generator.ready && (
        <TextArea
          value={prompt}
          onChangeText={setPrompt}
          placeholder={t(`aiPlan.${variant}.placeholder`)}
          accessibilityLabel={t(`aiPlan.${variant}.title`)}
          maxLength={2000}
          minHeight={110}
        />
      )}
      {generator.busy && (
        <View style={{ alignItems: "center", gap: 8, padding: 16 }}>
          <ActivityIndicator color={colors.accentLimeInk} />
          <Label tone="secondary" size={12}>
            {t("aiPlan.working", { name: profile.assistantName })}
          </Label>
        </View>
      )}
      {generator.error && <Label tone="danger">{generator.error}</Label>}
      {draft && (
        <>
          {(draft.title || draft.description) && (
            <Card style={{ padding: 14, gap: 6 }}>
              {draft.title ? (
                <Label size={15} weight="700">
                  {draft.title}
                </Label>
              ) : null}
              {draft.description ? (
                <Label tone="secondary" size={12} style={{ lineHeight: 18 }}>
                  {draft.description}
                </Label>
              ) : null}
            </Card>
          )}
          <Section title={t("aiPlan.preview", { count: draft.items.length })}>
            {draft.items.map((item, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: generated previews have no identity.
              <Card key={index} style={{ padding: 12, gap: 3, borderRadius: 16 }}>
                <Label size={13} weight="600">
                  {item.title}
                </Label>
                {item.detail ? (
                  <Label tone="secondary" size={11}>
                    {item.detail}
                  </Label>
                ) : null}
              </Card>
            ))}
          </Section>
        </>
      )}
      {error && <Label tone="danger">{error}</Label>}
    </FormScreen>
  );
}
