import { MISSION_CATEGORIES, type MissionCategory } from "@saporb/contracts";
import { listFocusSessions, listNotes, shiftDateKey } from "@saporb/core";
import { router } from "expo-router";
import {
  CalendarPlus,
  Ellipsis,
  MessageCircle,
  Pencil,
  Plus,
  Sparkles,
  SquarePen,
  Timer,
  Trash2,
} from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useProfile, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Chip, ChipRow, Field, Label, Section } from "../../ui/components";
import { FormScreen, GradientButton, IconButton, PickerSheet, ProgressBar } from "../../ui/controls";
import { DatePicker } from "../finance/DatePicker";
import { useSubmit } from "../finance/hooks";
import { CheckCircle, growthStyles, openFocus, PillButton, TextArea, useScheduleToday } from "./components";
import { keyFromLocal, localDate, progressOf } from "./helpers";
import { useConfirmDelete, useDateFormat, useDuration, useQuickAction, useToday } from "./hooks";
import { useDaysLeft, useDiscussPlan } from "./PlansTab";
import { type Plan, type PlanKind, type PlanStep, stepXp, usePlanActions, usePlans } from "./plans";

export function PlanScreen({ kind, id }: { kind: PlanKind; id: string }) {
  const { t } = useTranslation();
  const plan = usePlans(kind, id);
  const found = plan?.[0];
  if (!found) {
    return (
      <FormScreen title="">{plan ? <Label tone="secondary">{t("growth.missing")}</Label> : null}</FormScreen>
    );
  }
  return <PlanDetail kind={kind} plan={found} />;
}

function PlanDetail({ kind, plan }: { kind: PlanKind; plan: Plan }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { modules } = useProfile();
  const actions = usePlanActions(kind);
  const quick = useQuickAction();
  const confirmDelete = useConfirmDelete();
  const discuss = useDiscussPlan(kind);
  const daysLeft = useDaysLeft();
  const schedule = useScheduleToday();
  const [menu, setMenu] = useState<PlanStep | null>(null);
  const learning = kind === "learning";
  const progress = progressOf(plan.completed, plan.steps.length);
  const accent = !learning && progress >= 0.5 ? colors.accentMint : colors.accentIndigo;
  const link = learning ? { subjectId: plan.id } : { missionId: plan.id };
  const editStep = (stepId?: string) =>
    router.push({
      pathname: "/plan-step",
      params: { kind, planId: plan.id, ...(stepId ? { id: stepId } : {}) },
    });
  const later = (task: () => void) => setTimeout(task, 350);

  return (
    <FormScreen
      title={plan.title}
      right={
        <IconButton
          icon={Pencil}
          label={t("common.edit")}
          onPress={() => router.push({ pathname: "/plan-form", params: { kind, id: plan.id } })}
        />
      }
    >
      <Card style={growthStyles.card}>
        <View style={growthStyles.between}>
          <Label size={13} weight="700" style={{ flex: 1 }}>
            {t(`plans.${kind}.progress`, { done: plan.completed, total: plan.steps.length })}
          </Label>
          <Label size={13} weight="700" style={{ color: accent }}>
            {Math.round(progress * 100)}%
          </Label>
        </View>
        <ProgressBar value={progress} color={accent} height={6} />
        {plan.description ? (
          <Label tone="secondary" size={12} style={{ lineHeight: 18 }}>
            {plan.description}
          </Label>
        ) : null}
        {plan.category && (
          <Label tone="secondary" size={11}>
            {t(`growth.missionCategories.${plan.category}`)} • {daysLeft(plan.daysLeft ?? 0)}
          </Label>
        )}
        {modules.includes("planning") && <FocusTotal link={link} />}
      </Card>

      <View style={{ flexDirection: "row", gap: 8 }}>
        <PillButton
          flex
          icon={Plus}
          variant="primary"
          title={t(`plans.${kind}.addStep`)}
          onPress={() => editStep()}
        />
        <PillButton
          flex
          icon={Sparkles}
          title={t(`plans.${kind}.aiSteps`)}
          onPress={() => router.push({ pathname: "/ai-plan", params: { kind, id: plan.id } })}
        />
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <PillButton
          flex
          icon={MessageCircle}
          title={t(`plans.${kind}.discuss`)}
          onPress={() => discuss(plan)}
        />
        {modules.includes("planning") && (
          <PillButton
            flex
            icon={Timer}
            title={t("growth.startFocus")}
            onPress={() => openFocus({ title: plan.title, ...link })}
          />
        )}
      </View>

      <Section title={t(`plans.${kind}.stepsTitle`)}>
        {plan.steps.length === 0 && (
          <Label tone="secondary" size={12}>
            {t(`plans.${kind}.noSteps`)}
          </Label>
        )}
        {plan.steps.map((step) => (
          <Card key={step.id} style={[growthStyles.row, { padding: 14, borderRadius: 18, gap: 12 }]}>
            <CheckCircle
              checked={step.completed}
              label={step.title}
              color={colors.accentIndigo}
              onPress={() => quick(() => actions.updateStep(step.id, { completed: !step.completed }))}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => editStep(step.id)}
              style={{ flex: 1, gap: 3 }}
            >
              <Label
                size={13}
                weight="700"
                tone={step.completed ? "secondary" : "primary"}
                style={step.completed && { textDecorationLine: "line-through" }}
              >
                {step.title}
              </Label>
              <Label tone="secondary" size={11} numberOfLines={2}>
                {step.notes || `+${stepXp(kind)} XP`}
              </Label>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("growth.more")}
              hitSlop={10}
              onPress={() => setMenu(step)}
            >
              <Ellipsis size={18} color={colors.textSecondary} />
            </Pressable>
          </Card>
        ))}
      </Section>

      {learning && modules.includes("notes") && <LinkedNotes subjectId={plan.id} title={plan.title} />}

      <PickerSheet
        visible={menu !== null}
        title={menu?.title ?? ""}
        value={null}
        options={[
          ...(modules.includes("planning")
            ? [
                { value: "focus", label: t("growth.startFocus"), icon: Timer },
                { value: "schedule", label: t("growth.scheduleToday"), icon: CalendarPlus },
              ]
            : []),
          ...(modules.includes("notes") ? [{ value: "note", label: t("notes.new"), icon: SquarePen }] : []),
          { value: "edit", label: t("common.edit"), icon: Pencil },
          { value: "delete", label: t("common.delete"), icon: Trash2 },
        ]}
        onSelect={(value) => {
          const step = menu;
          if (!step) return;
          if (value === "focus") later(() => openFocus({ title: step.title, ...link }));
          if (value === "schedule") later(() => void schedule(step.title, learning ? "study" : "personal"));
          if (value === "note") {
            later(() =>
              router.push({
                pathname: "/note",
                params: { title: step.title, ...(learning ? { subjectId: plan.id } : {}) },
              }),
            );
          }
          if (value === "edit") later(() => editStep(step.id));
          if (value === "delete")
            later(() => confirmDelete(step.title, () => quick(() => actions.removeStep(step.id))));
        }}
        onClose={() => setMenu(null)}
      />
    </FormScreen>
  );
}

function FocusTotal({ link }: { link: { subjectId: string } | { missionId: string } }) {
  const { t } = useTranslation();
  const duration = useDuration();
  const focus = useQuery(listFocusSessions, { ...link, limit: 500 });
  if (!focus?.totalMinutes) return null;
  return (
    <Label tone="accent" size={11} weight="600">
      {t("focus.totalFor", { duration: duration(focus.totalMinutes) })}
    </Label>
  );
}

function LinkedNotes({ subjectId, title }: { subjectId: string; title: string }) {
  const { t } = useTranslation();
  const notes = useQuery(listNotes, { subjectId, limit: 20 });
  return (
    <Section title={t("notes.linked")}>
      {notes?.map((note) => (
        <Pressable
          key={note.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: "/note", params: { id: note.id } })}
        >
          <Card style={[growthStyles.row, { padding: 12, borderRadius: 16 }]}>
            <Label size={16}>{note.emoji}</Label>
            <Label size={12} weight="600" numberOfLines={1} style={{ flex: 1 }}>
              {note.title}
            </Label>
            <Label tone="secondary" size={11}>
              {t("notes.words", { count: note.words })}
            </Label>
          </Card>
        </Pressable>
      ))}
      <PillButton
        icon={SquarePen}
        title={t("notes.new")}
        onPress={() => router.push({ pathname: "/note", params: { subjectId, title } })}
      />
    </Section>
  );
}

export function PlanFormScreen({ kind, id }: { kind: PlanKind; id?: string }) {
  const plans = usePlans(kind, id);
  if (!id) return <PlanForm kind={kind} />;
  const plan = plans?.[0];
  if (!plan) return <FormScreen title="">{null}</FormScreen>;
  return <PlanForm kind={kind} plan={plan} />;
}

function PlanForm({ kind, plan }: { kind: PlanKind; plan?: Plan }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const actions = usePlanActions(kind);
  const today = useToday();
  const format = useDateFormat();
  const confirmDelete = useConfirmDelete();
  const { busy, error, submit } = useSubmit();
  const [title, setTitle] = useState(plan?.title ?? "");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [category, setCategory] = useState<MissionCategory>(plan?.category ?? "career");
  const [deadline, setDeadline] = useState(plan?.deadline ?? shiftDateKey(today, 365));
  const [picking, setPicking] = useState(false);

  const save = async () => {
    const input = { title, description, category, deadline };
    let created: string | null = null;
    const ok = await submit(async () => {
      if (plan) await actions.update(plan.id, input);
      else created = await actions.create(input);
    });
    if (!ok) return;
    if (created) router.replace({ pathname: "/plan", params: { kind, id: created } });
    else router.back();
  };

  const remove = () => {
    if (!plan) return;
    confirmDelete(plan.title, async () => {
      if (await submit(() => actions.remove(plan.id))) router.dismiss(2);
    });
  };

  return (
    <FormScreen
      title={plan ? t(`plans.${kind}.edit`) : t(`plans.${kind}.new`)}
      right={
        plan ? (
          <IconButton icon={Trash2} label={t("common.delete")} color={colors.accentCoral} onPress={remove} />
        ) : undefined
      }
      footer={
        <GradientButton
          title={t("common.save")}
          disabled={!title.trim()}
          loading={busy}
          onPress={() => void save()}
        />
      }
    >
      <Field
        value={title}
        onChangeText={setTitle}
        placeholder={t(`plans.${kind}.namePlaceholder`)}
        accessibilityLabel={t(`plans.${kind}.namePlaceholder`)}
        maxLength={120}
        autoFocus={!plan}
      />
      <Section title={t("growth.description")}>
        <TextArea
          value={description}
          onChangeText={setDescription}
          maxLength={2000}
          accessibilityLabel={t("growth.description")}
        />
      </Section>
      {kind === "mission" && (
        <>
          <Section title={t("growth.category")}>
            <ChipRow>
              {MISSION_CATEGORIES.map((value) => (
                <Chip
                  key={value}
                  label={t(`growth.missionCategories.${value}`)}
                  selected={category === value}
                  onPress={() => setCategory(value)}
                />
              ))}
            </ChipRow>
          </Section>
          <Section title={t("plans.deadline")}>
            <Pressable accessibilityRole="button" onPress={() => setPicking(!picking)}>
              <Card style={{ padding: 14, borderRadius: 16 }}>
                <Label weight="600">{format(deadline)}</Label>
              </Card>
            </Pressable>
            {picking && (
              <DatePicker
                value={localDate(deadline).getTime()}
                onChange={(value) => {
                  setDeadline(keyFromLocal(value));
                  setPicking(false);
                }}
              />
            )}
          </Section>
        </>
      )}
      {error && <Label tone="danger">{error}</Label>}
    </FormScreen>
  );
}

export function PlanStepScreen({ kind, planId, id }: { kind: PlanKind; planId: string; id?: string }) {
  const plans = usePlans(kind, planId);
  if (!id) return <StepForm kind={kind} planId={planId} />;
  const step = plans?.[0]?.steps.find((item) => item.id === id);
  if (!step) return <FormScreen title="">{null}</FormScreen>;
  return <StepForm kind={kind} planId={planId} step={step} />;
}

function StepForm({ kind, planId, step }: { kind: PlanKind; planId: string; step?: PlanStep }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const actions = usePlanActions(kind);
  const confirmDelete = useConfirmDelete();
  const { busy, error, submit } = useSubmit();
  const [title, setTitle] = useState(step?.title ?? "");
  const [notes, setNotes] = useState(step?.notes ?? "");

  const save = async () => {
    const ok = await submit(() =>
      step ? actions.updateStep(step.id, { title, notes }) : actions.addSteps(planId, [{ title, notes }]),
    );
    if (ok) router.back();
  };

  return (
    <FormScreen
      title={step ? t(`plans.${kind}.editStep`) : t(`plans.${kind}.addStep`)}
      right={
        step ? (
          <IconButton
            icon={Trash2}
            label={t("common.delete")}
            color={colors.accentCoral}
            onPress={() =>
              confirmDelete(step.title, async () => {
                if (await submit(() => actions.removeStep(step.id))) router.back();
              })
            }
          />
        ) : undefined
      }
      footer={
        <GradientButton
          title={t("common.save")}
          disabled={!title.trim()}
          loading={busy}
          onPress={() => void save()}
        />
      }
    >
      <Field
        value={title}
        onChangeText={setTitle}
        placeholder={t(`plans.${kind}.stepPlaceholder`)}
        accessibilityLabel={t(`plans.${kind}.stepPlaceholder`)}
        maxLength={120}
        autoFocus={!step}
      />
      <Section title={t("growth.notesOptional")}>
        <TextArea
          value={notes}
          onChangeText={setNotes}
          maxLength={2000}
          accessibilityLabel={t("growth.notesOptional")}
        />
      </Section>
      {error && <Label tone="danger">{error}</Label>}
    </FormScreen>
  );
}
