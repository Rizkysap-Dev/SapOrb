import { useLocalSearchParams } from "expo-router";
import { PlanScreen } from "../src/features/growth/PlanScreen";
import { planKind } from "../src/features/growth/plans";

export default function PlanRoute() {
  const { kind, id } = useLocalSearchParams<{ kind?: string; id: string }>();
  return <PlanScreen kind={planKind(kind)} id={id} />;
}
