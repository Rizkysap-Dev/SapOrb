import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Label, tap } from "../../ui/components";
import { useMoney } from "../../ui/Money";

export function DatePicker({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { locale } = useMoney();
  const selected = new Date(value);
  const [month, setMonth] = useState(new Date(selected.getFullYear(), selected.getMonth(), 1));

  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const leading = (month.getDay() + 6) % 7;
  const total = new Date(year, monthIndex + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array(leading).fill(null),
    ...Array.from({ length: total }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);

  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(new Date(2024, 0, 1 + i)),
  );

  const pick = (day: number) => {
    tap();
    const next = new Date(value);
    next.setFullYear(year, monthIndex, day);
    onChange(next.getTime());
  };

  return (
    <Card style={{ gap: 8 }}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("finance.previousMonth")}
          hitSlop={10}
          onPress={() => setMonth(new Date(year, monthIndex - 1, 1))}
        >
          <ChevronLeft size={18} color={colors.textPrimary} />
        </Pressable>
        <Label weight="700">
          {new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(month)}
        </Label>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("finance.nextMonth")}
          hitSlop={10}
          onPress={() => setMonth(new Date(year, monthIndex + 1, 1))}
        >
          <ChevronRight size={18} color={colors.textPrimary} />
        </Pressable>
      </View>
      <View style={styles.grid}>
        {weekdays.map((day, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: weekday labels can repeat.
          <View key={i} style={styles.cell}>
            <Label tone="muted" size={11}>
              {day}
            </Label>
          </View>
        ))}
        {cells.map((day, i) => {
          const active =
            day === selected.getDate() &&
            monthIndex === selected.getMonth() &&
            year === selected.getFullYear();
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed calendar grid.
            <View key={i} style={styles.cell}>
              {day !== null && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => pick(day)}
                  style={[styles.day, active && { backgroundColor: colors.accentLime }]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "600",
                      color: active ? colors.textOnAccent : colors.textPrimary,
                    }}
                  >
                    {day}
                  </Text>
                </Pressable>
              )}
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 7}%`, height: 36, alignItems: "center", justifyContent: "center" },
  day: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
});
