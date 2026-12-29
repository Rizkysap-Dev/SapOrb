import { SettingsScreen } from "../../src/features/settings/SettingsScreen";
import { useApp } from "../../src/state/AppProvider";

export default function SettingsRoute() {
  const { generation } = useApp();
  return <SettingsScreen key={generation} />;
}
