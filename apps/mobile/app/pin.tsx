import { useLocalSearchParams } from "expo-router";
import { type PinMode, PinScreen } from "../src/features/security/PinScreen";

export default function PinRoute() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const value: PinMode = mode === "change" || mode === "disable" ? mode : "enable";
  return <PinScreen mode={value} />;
}
