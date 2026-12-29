import { useLocalSearchParams } from "expo-router";
import { AI_PLAN_KINDS, AiPlanScreen } from "../src/features/growth/AiPlanScreen";

export default function AiPlanRoute() {
  const { kind, id, date } = useLocalSearchParams<{ kind?: string; id?: string; date?: string }>();
  return (
    <AiPlanScreen kind={AI_PLAN_KINDS.find((item) => item === kind) ?? "learning"} id={id} date={date} />
  );
}
