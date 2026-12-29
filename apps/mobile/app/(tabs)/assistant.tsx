import { useLocalSearchParams } from "expo-router";
import { AssistantScreen } from "../../src/features/assistant/AssistantScreen";
import { useApp } from "../../src/state/AppProvider";

export default function AssistantRoute() {
  const { scan, prompt, about, at } = useLocalSearchParams<{
    scan?: string;
    prompt?: string;
    about?: string;
    at?: string;
  }>();
  const { generation } = useApp();
  return <AssistantScreen key={generation} scan={scan} prompt={prompt} about={about} request={at} />;
}
