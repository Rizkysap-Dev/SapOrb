import { durationMinutes, listTemplates, weekdayOf } from "@saporb/core";
import { router } from "expo-router";
import { CalendarPlus, Plus, Sparkles } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Label } from "../../ui/components";
import { EmptyState, FormScreen, IconButton, SubTabs } from "../../ui/controls";
import { useWeekdayName } from "./AgendaItemScreen";
import { growthStyles, PillButton } from "./components";
import { useDuration, useToday } from "./hooks";

export function TemplatesScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const today = useToday();
  const weekdayName = useWeekdayName();
  const duration = useDuration();
  const [weekday, setWeekday] = useState(String(weekdayOf(today)));
  const templates = useQuery(listTemplates, {});
  const items = templates?.filter((item) => String(item.weekday) === weekday) ?? [];
  const open = (id?: string) =>
    router.push({ pathname: "/agenda-item", params: { weekday, ...(id ? { id } : {}) } });

  return (
    <FormScreen
      title={t("growth.weeklyTemplate")}
      right={
        <IconButton
          icon={Sparkles}
          label={t("growth.createWithAi")}
          color={colors.accentLimeInk}
          onPress={() => router.push({ pathname: "/ai-plan", params: { kind: "template" } })}
        />
      }
    >
      <Label tone="secondary" size={12}>
        {t("growth.templateBody")}
      </Label>
      <SubTabs
        value={weekday}
        onChange={setWeekday}
        options={[1, 2, 3, 4, 5, 6, 7].map((day) => ({
          value: String(day),
          label: weekdayName(day, "short").slice(0, 2),
        }))}
      />
      <View style={growthStyles.between}>
        <Label size={15} weight="700">
          {weekdayName(Number(weekday))}
        </Label>
        <PillButton icon={Plus} variant="primary" title={t("growth.addTemplate")} onPress={() => open()} />
      </View>
      {templates && items.length === 0 && <EmptyState icon={CalendarPlus} title={t("growth.noTemplate")} />}
      {items.map((item) => (
        <Pressable key={item.id} accessibilityRole="button" onPress={() => open(item.id)}>
          <Card style={[growthStyles.row, { padding: 14, borderRadius: 18 }]}>
            <Label size={20}>{item.emoji}</Label>
            <View style={{ flex: 1, gap: 3 }}>
              <Label size={13} weight="700" numberOfLines={1}>
                {item.title}
              </Label>
              <Label tone="secondary" size={11}>
                {item.startTime}–{item.endTime} • {duration(durationMinutes(item))} •{" "}
                {t(`growth.activityCategories.${item.category}`)}
              </Label>
            </View>
          </Card>
        </Pressable>
      ))}
    </FormScreen>
  );
}
