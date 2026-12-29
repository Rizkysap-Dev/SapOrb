import { useLocalSearchParams } from "expo-router";
import { FINANCE_TABS, FinanceScreen } from "../../src/features/finance/FinanceScreen";
import { useApp } from "../../src/state/AppProvider";

export default function FinanceRoute() {
  const { tab, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const { generation } = useApp();
  const initialTab = FINANCE_TABS.find((item) => item === tab);
  return <FinanceScreen key={generation} initialTab={initialTab} request={at} />;
}
