import { useLocalSearchParams } from "expo-router";
import { PlanFormScreen } from "../src/features/growth/PlanScreen";
import { planKind } from "../src/features/growth/plans";

export default function PlanFormRoute() {
  const { kind, id } = useLocalSearchParams<{ kind?: string; id?: string }>();
  return <PlanFormScreen kind={planKind(kind)} id={id} />;
}
