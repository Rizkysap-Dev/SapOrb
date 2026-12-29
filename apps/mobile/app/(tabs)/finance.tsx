import { useLocalSearchParams } from "expo-router";
import { FinanceScreen, type FinanceTab } from "../../src/features/finance/FinanceScreen";
import { useApp } from "../../src/state/AppProvider";

const TABS: FinanceTab[] = ["summary", "cashflow", "budgets"];

export default function FinanceRoute() {
  const { tab, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const { generation } = useApp();
  const initialTab = TABS.find((item) => item === tab);
  return <FinanceScreen key={generation} initialTab={initialTab} request={at} />;
}
