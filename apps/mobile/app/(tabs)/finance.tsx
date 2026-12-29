import { useLocalSearchParams } from "expo-router";
import { FinanceScreen, type FinanceTab } from "../../src/features/finance/FinanceScreen";

const TABS: FinanceTab[] = ["summary", "cashflow", "budgets"];

export default function FinanceRoute() {
  const { tab, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const initialTab = TABS.find((item) => item === tab);
  return <FinanceScreen initialTab={initialTab} request={at} />;
}
