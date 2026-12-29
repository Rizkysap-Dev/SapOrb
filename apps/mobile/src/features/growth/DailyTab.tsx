import {
  applyTemplate,
  durationMinutes,
  listAgenda,
  listFocusSessions,
  listTemplates,
  shiftDateKey,
  weekdayOf,
  weekStart,
} from "@saporb/core";
import { router } from "expo-router";
import { CalendarPlus, ChevronLeft, ChevronRight, Plus, Sparkles } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useApp, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Label, tap } from "../../ui/components";
import { EmptyState, IconButton } from "../../ui/controls";
import { useSubmit } from "../finance/hooks";
import { AgendaCard, growthStyles, PillButton } from "./components";
import { useDateFormat, useDuration, useToday } from "./hooks";

export function DailyTab() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const today = useToday();
  const format = useDateFormat();
  const duration = useDuration();
  const { busy, error, submit } = useSubmit();
  const [date, setDate] = useState(today);
  const start = weekStart(date);
  const week = Array.from({ length: 7 }, (_, i) => shiftDateKey(start, i));
  const items = useQuery(listAgenda, { from: date, to: date });
  const focus = useQuery(listFocusSessions, { from: date, to: date, limit: 100 });
  const templates = useQuery(listTemplates, { weekday: weekdayOf(date) });
  const agenda = items?.filter((item) => item.date === date) ?? [];
  const done = agenda.filter((item) => item.completed).length;
  const planned = agenda.reduce((sum, item) => sum + durationMinutes(item), 0);
  const add = () => router.push({ pathname: "/agenda-item", params: { date } });

  return (
    <>
      <View style={growthStyles.between}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("growth.previousWeek")}
          hitSlop={10}
          onPress={() => setDate(shiftDateKey(date, -7))}
        >
          <ChevronLeft size={18} color={colors.textSecondary} />
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setDate(today)}>
          <Label size={12} weight="600" tone={date === today ? "secondary" : "accent"}>
            {date === today
              ? format(date, { weekday: "long", day: "numeric", month: "long" })
              : t("growth.backToToday")}
          </Label>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("growth.nextWeek")}
          hitSlop={10}
          onPress={() => setDate(shiftDateKey(date, 7))}
        >
          <ChevronRight size={18} color={colors.textSecondary} />
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {week.map((day) => {
          const selected = day === date;
          return (
            <Pressable
              key={day}
              accessibilityRole="button"
              accessibilityLabel={format(day, { weekday: "long", day: "numeric", month: "long" })}
              accessibilityState={{ selected }}
              onPress={() => {
                tap();
                setDate(day);
              }}
              style={[
                styles.day,
                {
                  backgroundColor: selected ? colors.accentLime : colors.bgCard,
                  borderColor: selected ? colors.accentLime : colors.borderSubtle,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 10,
                  fontWeight: "500",
                  color: selected ? colors.textOnAccent : colors.textSecondary,
                }}
              >
                {format(day, { weekday: "short" }).slice(0, 3)}
              </Text>
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: "700",
                  color: selected
                    ? colors.textOnAccent
                    : day === today
                      ? colors.accentLimeInk
                      : colors.textPrimary,
                }}
              >
                {format(day, { day: "numeric" })}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Card style={[growthStyles.row, { padding: 14, borderRadius: 18 }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Label size={14} weight="700">
            {t("growth.agendaDone", { done, total: agenda.length })}
          </Label>
          <Label tone="secondary" size={11}>
            {t("growth.dayStats", { planned: duration(planned), focus: duration(focus?.totalMinutes ?? 0) })}
          </Label>
        </View>
        <PillButton
          icon={Sparkles}
          variant="soft"
          title={t("growth.aiSuggest")}
          onPress={() => router.push({ pathname: "/ai-plan", params: { kind: "schedule", date } })}
        />
        <IconButton icon={Plus} accent size={32} label={t("growth.addAgenda")} onPress={add} />
      </Card>

      {items && agenda.length === 0 && (
        <EmptyState
          icon={CalendarPlus}
          title={t("growth.noAgenda")}
          body={
            templates?.length
              ? t("growth.templateAvailable", { count: templates.length })
              : t("growth.noAgendaBody")
          }
          action={
            <View style={{ gap: 10, alignSelf: "stretch", marginTop: 6 }}>
              {templates?.length ? (
                <Button
                  title={t("growth.applyTemplate")}
                  loading={busy}
                  onPress={() => void submit(() => run(applyTemplate, { date }))}
                />
              ) : null}
              <Button
                variant={templates?.length ? "secondary" : "primary"}
                title={t("growth.addAgenda")}
                onPress={add}
              />
            </View>
          }
        />
      )}
      {error && <Label tone="danger">{error}</Label>}
      <View style={{ gap: 10 }}>
        {agenda.map((item) => (
          <AgendaCard key={item.id} item={item} />
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  day: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 8, borderRadius: 14, borderWidth: 1 },
});
