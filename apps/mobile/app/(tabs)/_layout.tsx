import { Tabs } from "expo-router/js-tabs";
import { TabBar } from "../../src/features/shell/TabBar";
import { useTheme } from "../../src/theme/ThemeProvider";

export default function TabsLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bgApp } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="finance" />
      <Tabs.Screen name="assistant" />
      <Tabs.Screen name="growth" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
