import { useLocalSearchParams } from "expo-router";
import { GrowthScreen } from "../../src/features/growth/GrowthScreen";
import { GROWTH_TABS } from "../../src/features/growth/helpers";
import { useApp } from "../../src/state/AppProvider";

export default function GrowthRoute() {
  const { tab, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const { generation } = useApp();
  const initialTab = GROWTH_TABS.find((item) => item.tab === tab)?.tab;
  return <GrowthScreen key={generation} initialTab={initialTab} request={at} />;
}
