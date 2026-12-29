import type { AgendaItem } from "@saporb/contracts";
import { createAgendaItem, durationMinutes, updateAgendaItem, XP_REWARDS } from "@saporb/core";
import { router } from "expo-router";
import { Check, CirclePlay, type LucideIcon, Plus, Sparkles } from "lucide-react-native";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, StyleSheet, Text, type TextInputProps, View } from "react-native";
import { useApp } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Field, Label, tap } from "../../ui/components";
import { nextSlot } from "./helpers";
import { useDuration, useQuickAction, useToday } from "./hooks";

export function PillButton({
  icon: Icon,
  title,
  onPress,
  variant = "secondary",
  flex,
  disabled,
}: {
  icon?: LucideIcon;
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "elevated" | "soft";
  flex?: boolean;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const look = {
    primary: { bg: colors.accentLime, border: colors.accentLime, ink: colors.textOnAccent },
    secondary: { bg: colors.bgCard, border: colors.borderSubtle, ink: colors.textPrimary },
    elevated: { bg: colors.bgCardElevated, border: colors.bgCardElevated, ink: colors.textPrimary },
    soft: { bg: colors.accentLimeDark, border: colors.accentLimeDark, ink: colors.accentLimeInk },
  }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.pill,
        {
          backgroundColor: look.bg,
          borderColor: look.border,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
        flex && { flex: 1 },
      ]}
    >
      {Icon && <Icon size={13} color={look.ink} strokeWidth={2.4} />}
      <Text numberOfLines={1} style={{ color: look.ink, fontSize: 12, fontWeight: "700", flexShrink: 1 }}>
        {title}
      </Text>
    </Pressable>
  );
}

export function CreateRow({ onManual, onAi }: { onManual: () => void; onAi: () => void }) {
  const { t } = useTranslation();
  return (
    <View style={styles.row}>
      <PillButton flex icon={Plus} title={t("growth.addManually")} onPress={onManual} />
      <PillButton flex icon={Sparkles} variant="primary" title={t("growth.createWithAi")} onPress={onAi} />
    </View>
  );
}

export function StatCard({ value, label, color }: { value: string | number; label: string; color: string }) {
  return (
    <Card style={{ flex: 1, alignItems: "center", gap: 2, padding: 12, borderRadius: 16 }}>
      <Label size={18} weight="700" style={{ color }}>
        {value}
      </Label>
      <Label tone="secondary" size={10} weight="500" numberOfLines={1}>
        {label}
      </Label>
    </Card>
  );
}

export function CheckCircle({
  checked,
  label,
  onPress,
  color,
}: {
  checked: boolean;
  label: string;
  onPress: () => void;
  color?: string;
}) {
  const { colors } = useTheme();
  const fill = color ?? colors.accentMint;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      hitSlop={10}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[
        styles.check,
        checked ? { backgroundColor: fill, borderColor: fill } : { borderColor: colors.textMuted },
      ]}
    >
      {checked && <Check size={14} color={colors.textOnMint} strokeWidth={3} />}
    </Pressable>
  );
}

export function TextArea({ minHeight = 90, style, ...props }: TextInputProps & { minHeight?: number }) {
  return (
    <Field
      multiline
      textAlignVertical="top"
      {...props}
      style={[{ minHeight, paddingTop: 14, paddingBottom: 14, lineHeight: 21 }, style]}
    />
  );
}

export function openFocus(
  params: {
    title?: string;
    minutes?: number;
    agendaItemId?: string;
    subjectId?: string;
    missionId?: string;
  } = {},
) {
  const { minutes, ...rest } = params;
  router.push({ pathname: "/focus", params: { ...rest, ...(minutes ? { minutes: String(minutes) } : {}) } });
}

export function AgendaCard({ item }: { item: AgendaItem }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const quick = useQuickAction();
  const duration = useDuration();
  const minutes = durationMinutes(item);
  return (
    <Card style={[styles.agenda, !item.completed && { borderColor: `${colors.accentLime}3D` }]}>
      <CheckCircle
        checked={item.completed}
        label={item.title}
        onPress={() => quick(() => run(updateAgendaItem, { id: item.id, completed: !item.completed }))}
      />
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: "/agenda-item", params: { id: item.id } })}
        style={{ flex: 1, gap: 3 }}
      >
        <Label
          size={13}
          weight="700"
          numberOfLines={1}
          tone={item.completed ? "secondary" : "primary"}
          style={item.completed && { textDecorationLine: "line-through" }}
        >
          {item.emoji ? `${item.emoji} ` : ""}
          {item.title}
        </Label>
        <Label tone="secondary" size={11} numberOfLines={1}>
          {[
            item.startTime,
            duration(minutes),
            t(`growth.activityCategories.${item.category}`),
            `+${XP_REWARDS.agenda_item} XP`,
          ].join(" • ")}
        </Label>
      </Pressable>
      {!item.completed && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("growth.startFocus")}
          hitSlop={10}
          onPress={() => {
            tap();
            openFocus({
              title: item.title,
              agendaItemId: item.id,
              minutes: Math.max(15, Math.min(120, minutes || 25)),
            });
          }}
        >
          <CirclePlay size={24} color={colors.accentLimeInk} />
        </Pressable>
      )}
    </Card>
  );
}

/** Adds a one-hour item to today's agenda. */
export function useScheduleToday() {
  const { t } = useTranslation();
  const { run } = useApp();
  const today = useToday();
  return useCallback(
    async (title: string, category: AgendaItem["category"] = "study") => {
      try {
        await run(createAgendaItem, {
          title: title.slice(0, 120),
          category,
          date: today,
          ...nextSlot(new Date()),
        });
        Alert.alert(t("growth.scheduled"));
      } catch {
        Alert.alert(t("common.error"));
      }
    },
    [run, t, today],
  );
}

export const growthStyles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  card: { padding: 14, gap: 10 },
});

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  agenda: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 18 },
});
