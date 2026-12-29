import { useLocalSearchParams } from "expo-router";
import { PlanStepScreen } from "../src/features/growth/PlanScreen";
import { planKind } from "../src/features/growth/plans";

export default function PlanStepRoute() {
  const { kind, planId, id } = useLocalSearchParams<{ kind?: string; planId: string; id?: string }>();
  return <PlanStepScreen kind={planKind(kind)} planId={planId} id={id} />;
}
