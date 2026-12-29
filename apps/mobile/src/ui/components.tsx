import * as Haptics from "expo-haptics";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  type TextProps,
  View,
  type ViewProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeProvider";
import { radius, spacing } from "../theme/tokens";

export const tap = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);

type Tone = "primary" | "secondary" | "muted" | "accent" | "danger";

export function Label({
  tone = "primary",
  size = 14,
  weight = "400",
  style,
  ...props
}: TextProps & { tone?: Tone; size?: number; weight?: "400" | "500" | "600" | "700" }) {
  const { colors } = useTheme();
  const color = {
    primary: colors.textPrimary,
    secondary: colors.textSecondary,
    muted: colors.textMuted,
    accent: colors.accentLimeInk,
    danger: colors.accentCoral,
  }[tone];
  return <Text {...props} style={[{ color, fontSize: size, fontWeight: weight }, style]} />;
}

export function Card({ style, ...props }: ViewProps) {
  const { colors } = useTheme();
  return (
    <View
      {...props}
      style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }, style]}
    />
  );
}

export function Screen({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bgApp }}
      contentContainerStyle={{
        paddingTop: insets.top + 12,
        paddingHorizontal: spacing.screen,
        paddingBottom: insets.bottom + 110,
        gap: 16,
      }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export function Button({
  title,
  onPress,
  variant = "primary",
  disabled,
  loading,
}: {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary";
  disabled?: boolean;
  loading?: boolean;
}) {
  const { colors } = useTheme();
  const primary = variant === "primary";
  const ink = primary ? colors.textOnAccent : colors.textPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
      disabled={disabled || loading}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: primary ? colors.accentLime : colors.bgCard,
          borderColor: primary ? colors.accentLime : colors.borderSubtle,
          opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={ink} />
      ) : (
        <Text style={{ color: ink, fontSize: 15, fontWeight: "700" }}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? colors.pillActiveBg : colors.bgCard,
          borderColor: selected ? colors.pillActiveBg : colors.borderSubtle,
        },
      ]}
    >
      <Text
        style={{
          color: selected ? colors.pillActiveText : colors.textSecondary,
          fontSize: 13,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={styles.chipRow}>{children}</View>;
}

export function Field(props: TextInputProps) {
  const { colors } = useTheme();
  return (
    <TextInput
      placeholderTextColor={colors.textMuted}
      {...props}
      style={[
        styles.field,
        { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle, color: colors.textPrimary },
        props.style,
      ]}
    />
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Label tone="secondary" size={12} weight="600">
        {title}
      </Label>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing.card, borderRadius: radius.card, borderWidth: 1, gap: 12 },
  button: {
    minHeight: 50,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.pill, borderWidth: 1 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  field: { minHeight: 50, borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, fontSize: 15 },
});
