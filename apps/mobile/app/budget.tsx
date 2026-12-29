import { useLocalSearchParams } from "expo-router";
import { BudgetScreen } from "../src/features/finance/BudgetScreens";

export default function BudgetRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <BudgetScreen id={id} />;
}
