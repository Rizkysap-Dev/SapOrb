import { useLocalSearchParams } from "expo-router";
import { AssistantScreen } from "../../src/features/assistant/AssistantScreen";
import { useApp } from "../../src/state/AppProvider";

export default function AssistantRoute() {
  const { scan } = useLocalSearchParams<{ scan?: string }>();
  const { generation } = useApp();
  return <AssistantScreen key={generation} scan={scan} />;
}
