import {
  ACTIVITY_CATEGORIES,
  type ActivityCategory,
  type AgendaItem,
  dateKeySchema,
  type TemplateActivity,
} from "@saporb/contracts";
import {
  ACTIVITY_EMOJI,
  createAgendaItem,
  createTemplate,
  deleteAgendaItem,
  deleteTemplate,
  fromMinutes,
  getAgendaItem,
  listTemplates,
  toMinutes,
  updateAgendaItem,
  updateTemplate,
} from "@saporb/core";
import { router } from "expo-router";
import { Trash2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useApp } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Chip, ChipRow, Field, Label, Section } from "../../ui/components";
import { FormScreen, GradientButton, IconButton } from "../../ui/controls";
import { DatePicker } from "../finance/DatePicker";
import { useSubmit } from "../finance/hooks";
import { growthStyles, TextArea } from "./components";
import { isValidRange, keyFromLocal, localDate, nextSlot, parseClock } from "./helpers";
import { useConfirmDelete, useDateFormat, useDuration, useToday } from "./hooks";

type Item = AgendaItem | TemplateActivity;

export function AgendaItemScreen({ id, date, weekday }: { id?: string; date?: string; weekday?: string }) {
  const { t } = useTranslation();
  const { run } = useApp();
  const [item, setItem] = useState<Item | null>(null);
  const [missing, setMissing] = useState(false);
  const template = weekday !== undefined;

  useEffect(() => {
    if (!id) return;
    const load: Promise<Item | undefined> = template
      ? run(listTemplates, {}).then((rows) => rows.find((row) => row.id === id))
      : run(getAgendaItem, { id });
    load.then(
      (found) => (found ? setItem(found) : setMissing(true)),
      () => setMissing(true),
    );
  }, [id, template, run]);

  if (id && !item) {
    return (
      <FormScreen title="">
        {missing ? <Label tone="secondary">{t("growth.missing")}</Label> : null}
      </FormScreen>
    );
  }
  return (
    <AgendaForm item={item} initialDate={date} initialWeekday={template ? Number(weekday) || 1 : null} />
  );
}

export function useWeekdayName() {
  const format = useDateFormat();
  // 2024-01-01 was a Monday.
  return (weekday: number, style: "long" | "short" = "long") =>
    format(`2024-01-0${weekday}`, { weekday: style });
}

function AgendaForm({
  item,
  initialDate,
  initialWeekday,
}: {
  item: Item | null;
  initialDate?: string;
  initialWeekday: number | null;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const today = useToday();
  const format = useDateFormat();
  const duration = useDuration();
  const weekdayName = useWeekdayName();
  const confirmDelete = useConfirmDelete();
  const { busy, error, submit } = useSubmit();
  const [fallback] = useState(() => nextSlot(new Date()));

  const [title, setTitle] = useState(item?.title ?? "");
  const [category, setCategory] = useState<ActivityCategory>(item?.category ?? "study");
  const [emoji, setEmoji] = useState(item?.emoji ?? ACTIVITY_EMOJI.study);
  const [start, setStart] = useState(item?.startTime ?? fallback.startTime);
  const [end, setEnd] = useState(item?.endTime ?? fallback.endTime);
  const [notes, setNotes] = useState(item?.notes ?? "");
  const [date, setDate] = useState(
    item && "date" in item
      ? item.date
      : dateKeySchema.safeParse(initialDate).success
        ? (initialDate as string)
        : today,
  );
  const [weekday, setWeekday] = useState(item && "weekday" in item ? item.weekday : (initialWeekday ?? 1));
  const [picking, setPicking] = useState(false);
  const template = initialWeekday !== null;

  const startTime = parseClock(start);
  const endTime = parseClock(end);
  const rangeValid = isValidRange(startTime, endTime);
  const valid = title.trim().length > 0 && rangeValid;

  const save = async () => {
    if (!startTime || !endTime) return;
    const fields = { title, category, emoji, startTime, endTime, notes };
    const ok = await submit(() => {
      if (template) {
        return item
          ? run(updateTemplate, { id: item.id, ...fields, weekday })
          : run(createTemplate, { ...fields, weekday });
      }
      return item
        ? run(updateAgendaItem, { id: item.id, ...fields, date })
        : run(createAgendaItem, { ...fields, date });
    });
    if (ok) router.back();
  };

  const remove = () => {
    if (!item) return;
    confirmDelete(item.title, async () => {
      const action = template ? deleteTemplate : deleteAgendaItem;
      if (await submit(() => run(action, { id: item.id }))) router.back();
    });
  };

  const heading = template
    ? item
      ? t("growth.editTemplate")
      : t("growth.addTemplate")
    : item
      ? t("growth.editAgenda")
      : t("growth.addAgenda");

  return (
    <FormScreen
      title={heading}
      right={
        item ? (
          <IconButton icon={Trash2} label={t("common.delete")} color={colors.accentCoral} onPress={remove} />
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
      <View style={growthStyles.row}>
        <Field
          value={emoji}
          onChangeText={setEmoji}
          maxLength={16}
          accessibilityLabel={t("growth.emoji")}
          style={{ width: 64, textAlign: "center", fontSize: 20, paddingHorizontal: 4 }}
        />
        <Field
          value={title}
          onChangeText={setTitle}
          placeholder={t("growth.agendaName")}
          accessibilityLabel={t("growth.agendaName")}
          maxLength={120}
          autoFocus={!item}
          style={{ flex: 1 }}
        />
      </View>
      <Section title={t("growth.category")}>
        <ChipRow>
          {ACTIVITY_CATEGORIES.map((value) => (
            <Chip
              key={value}
              label={t(`growth.activityCategories.${value}`)}
              selected={category === value}
              onPress={() => {
                if (!emoji || emoji === ACTIVITY_EMOJI[category]) setEmoji(ACTIVITY_EMOJI[value]);
                setCategory(value);
              }}
            />
          ))}
        </ChipRow>
      </Section>
      {template ? (
        <Section title={t("growth.weekday")}>
          <ChipRow>
            {[1, 2, 3, 4, 5, 6, 7].map((value) => (
              <Chip
                key={value}
                label={weekdayName(value, "short")}
                selected={weekday === value}
                onPress={() => setWeekday(value)}
              />
            ))}
          </ChipRow>
        </Section>
      ) : (
        <Section title={t("growth.date")}>
          <Pressable accessibilityRole="button" onPress={() => setPicking(!picking)}>
            <Card style={{ padding: 14, borderRadius: 16 }}>
              <Label weight="600">
                {format(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
              </Label>
            </Card>
          </Pressable>
          {picking && (
            <DatePicker
              value={localDate(date).getTime()}
              onChange={(value) => {
                setDate(keyFromLocal(value));
                setPicking(false);
              }}
            />
          )}
        </Section>
      )}
      <View style={growthStyles.row}>
        <View style={{ flex: 1 }}>
          <Section title={t("growth.start")}>
            <Field
              value={start}
              onChangeText={setStart}
              onBlur={() => startTime && setStart(startTime)}
              keyboardType="numbers-and-punctuation"
              maxLength={5}
              placeholder="08:00"
              accessibilityLabel={t("growth.start")}
            />
          </Section>
        </View>
        <View style={{ flex: 1 }}>
          <Section title={t("growth.end")}>
            <Field
              value={end}
              onChangeText={setEnd}
              onBlur={() => endTime && setEnd(endTime)}
              keyboardType="numbers-and-punctuation"
              maxLength={5}
              placeholder="09:00"
              accessibilityLabel={t("growth.end")}
            />
          </Section>
        </View>
      </View>
      {startTime && (
        <ChipRow>
          {[30, 60, 90, 120].map((minutes) => {
            const target = fromMinutes(toMinutes(startTime) + minutes);
            return (
              <Chip
                key={minutes}
                label={duration(minutes)}
                selected={endTime === target && toMinutes(startTime) + minutes < 24 * 60}
                onPress={() => setEnd(target)}
              />
            );
          })}
        </ChipRow>
      )}
      {!rangeValid && (
        <Label tone="danger" size={12}>
          {t("growth.invalidTime")}
        </Label>
      )}
      <Section title={t("growth.notesOptional")}>
        <TextArea
          value={notes}
          onChangeText={setNotes}
          maxLength={1000}
          accessibilityLabel={t("growth.notesOptional")}
        />
      </Section>
      {error && <Label tone="danger">{error}</Label>}
    </FormScreen>
  );
}
