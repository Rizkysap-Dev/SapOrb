import { ChevronRight, type LucideIcon } from "lucide-react-native";
import { Pressable, Switch, View } from "react-native";
import { useTheme } from "../../theme/ThemeProvider";
import { Label, tap } from "../../ui/components";

export function SettingsRow({
  icon: Icon,
  title,
  detail,
  onPress,
  toggle,
  danger,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  onPress?: () => void;
  toggle?: { value: boolean; onChange: (value: boolean) => void };
  danger?: boolean;
}) {
  const { colors } = useTheme();
  const content = (
    <>
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors.bgCardElevated,
        }}
      >
        <Icon size={17} color={danger ? colors.accentCoral : colors.accentLimeInk} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Label weight="600" tone={danger ? "danger" : "primary"}>
          {title}
        </Label>
        {detail ? (
          <Label tone="secondary" size={12}>
            {detail}
          </Label>
        ) : null}
      </View>
      {toggle ? (
        <Switch
          accessibilityLabel={title}
          value={toggle.value}
          onValueChange={(value) => {
            tap();
            toggle.onChange(value);
          }}
          trackColor={{ false: colors.bgPill, true: colors.accentLime }}
          thumbColor="#FFFFFF"
        />
      ) : (
        <ChevronRight size={16} color={colors.textMuted} />
      )}
    </>
  );
  const style = { flexDirection: "row" as const, alignItems: "center" as const, gap: 12 };
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [style, { opacity: pressed ? 0.7 : 1 }]}
    >
      {content}
    </Pressable>
  );
}
