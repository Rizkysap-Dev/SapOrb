import { useLocalSearchParams } from "expo-router";
import type { FormKind } from "../src/features/finance/entryForm";
import { TransactionScreen } from "../src/features/finance/TransactionScreen";

const KINDS: FormKind[] = ["expense", "income", "transfer"];

export default function TransactionRoute() {
  const { id, kind } = useLocalSearchParams<{ id?: string; kind?: string }>();
  return <TransactionScreen id={id} initialKind={KINDS.find((item) => item === kind)} />;
}
