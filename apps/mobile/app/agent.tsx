import { useLocalSearchParams } from "expo-router";
import { AgentScreen } from "../src/features/sync/AgentScreen";

export default function AgentRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <AgentScreen id={id} />;
}
