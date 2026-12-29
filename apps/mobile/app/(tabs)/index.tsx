import { HomeScreen } from "../../src/features/home/HomeScreen";
import { useApp } from "../../src/state/AppProvider";

export default function HomeRoute() {
  const { generation } = useApp();
  return <HomeScreen key={generation} />;
}
