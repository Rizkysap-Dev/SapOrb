import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { ArrowLeft, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeProvider";
import { radius, spacing } from "../theme/tokens";
import { Label, tap } from "./components";

export function IconButton({
  icon: Icon,
  label,
  onPress,
  accent,
  color,
  size = 38,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  accent?: boolean;
  color?: string;
  size?: number;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: accent ? colors.accentLime : colors.bgCard,
          borderColor: accent ? colors.accentLime : colors.borderSubtle,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      <Icon
        size={17}
        color={accent ? colors.textOnAccent : (color ?? colors.textPrimary)}
        strokeWidth={2.2}
      />
    </Pressable>
  );
}

export function SubTabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: 6 }}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              tap();
              onChange(option.value);
            }}
            style={[
              styles.subTab,
              {
                backgroundColor: selected ? colors.pillActiveBg : colors.bgCard,
                borderColor: selected ? colors.pillActiveBg : colors.borderSubtle,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 11,
                fontWeight: selected ? "700" : "600",
                color: selected ? colors.pillActiveText : colors.textSecondary,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.segmented, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              tap();
              onChange(option.value);
            }}
            style={[styles.segment, selected && { backgroundColor: colors.accentLime }]}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 11,
                fontWeight: "700",
                color: selected ? colors.textOnAccent : colors.textSecondary,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function GradientButton({
  title,
  onPress,
  disabled,
  loading,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
      disabled={disabled || loading}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({ opacity: disabled ? 0.45 : pressed ? 0.85 : 1 })}
    >
      <LinearGradient
        colors={["#C9EFE6", "#A8B8C8", "#F1AE89", "#F5F4F0"]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={styles.gradient}
      >
        {loading ? (
          <ActivityIndicator color={colors.textOnAccent} />
        ) : (
          <Text numberOfLines={1} style={{ color: colors.textOnAccent, fontSize: 15, fontWeight: "700" }}>
            {title}
          </Text>
        )}
      </LinearGradient>
    </Pressable>
  );
}

export function ProgressBar({ value, color, height = 8 }: { value: number; color: string; height?: number }) {
  const { colors } = useTheme();
  const ratio = Math.max(0, Math.min(1, value));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}
      style={{ height, borderRadius: height / 2, backgroundColor: colors.bgPill, overflow: "hidden" }}
    >
      <View style={{ width: `${ratio * 100}%`, height, borderRadius: height / 2, backgroundColor: color }} />
    </View>
  );
}

export function LegendDot({ color, text }: { color: string; text: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <Label tone="secondary" size={10} weight="500" numberOfLines={1}>
        {text}
      </Label>
    </View>
  );
}

/** Full-screen form with the shared sub-screen header. */
export function FormScreen({
  title,
  children,
  footer,
  right,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  right?: ReactNode;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bgApp }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={[styles.header, { marginTop: Platform.OS === "ios" ? 12 : insets.top + 8 }]}>
        <IconButton icon={ArrowLeft} label={t("common.back")} onPress={() => router.back()} size={40} />
        <Label size={16} weight="700" numberOfLines={1} style={{ flex: 1, textAlign: "center" }}>
          {title}
        </Label>
        <View style={{ width: 40, alignItems: "center" }}>{right}</View>
      </View>
      <ScrollView contentContainerStyle={styles.formBody} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {footer && <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

export function PickerSheet<T extends string>({
  visible,
  title,
  options,
  value,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  options: { value: T; label: string; detail?: string; icon?: LucideIcon }[];
  value: T | null;
  onSelect: (value: T) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={title} />
      <View style={[styles.sheet, { backgroundColor: colors.bgApp, paddingBottom: insets.bottom + 12 }]}>
        <Label size={16} weight="700" style={{ textAlign: "center", marginBottom: 12 }}>
          {title}
        </Label>
        <ScrollView contentContainerStyle={{ gap: 8 }}>
          {options.map(({ value: option, label, detail, icon: Icon }) => {
            const selected = option === value;
            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  tap();
                  onSelect(option);
                  onClose();
                }}
                style={[
                  styles.option,
                  {
                    backgroundColor: colors.bgCard,
                    borderColor: selected ? colors.accentLimeInk : colors.borderSubtle,
                  },
                ]}
              >
                {Icon && <Icon size={18} color={selected ? colors.accentLimeInk : colors.textSecondary} />}
                <Label weight="600" style={{ flex: 1 }} numberOfLines={1}>
                  {label}
                </Label>
                {detail && (
                  <Label tone="secondary" size={12}>
                    {detail}
                  </Label>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: "center", gap: 10, paddingVertical: 28, paddingHorizontal: 16 }}>
      <Icon size={30} color={colors.textMuted} />
      <Label weight="700" style={{ textAlign: "center" }}>
        {title}
      </Label>
      {body && (
        <Label tone="secondary" size={12} style={{ textAlign: "center" }}>
          {body}
        </Label>
      )}
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  iconButton: { borderWidth: 1, alignItems: "center", justifyContent: "center" },
  subTab: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  segmented: { flexDirection: "row", padding: 4, borderRadius: radius.pill, borderWidth: 1 },
  segment: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: radius.pill },
  gradient: {
    height: 52,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: spacing.screen,
    height: 52,
  },
  formBody: { paddingHorizontal: spacing.screen, paddingTop: 8, paddingBottom: 24, gap: 14 },
  footer: { paddingHorizontal: spacing.screen, paddingTop: 8, gap: 10 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: { maxHeight: "70%", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: spacing.screen },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
});
