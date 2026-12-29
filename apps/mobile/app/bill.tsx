import { useLocalSearchParams } from "expo-router";
import { BillScreen } from "../src/features/finance/BillsScreen";

export default function BillRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <BillScreen id={id} />;
}
