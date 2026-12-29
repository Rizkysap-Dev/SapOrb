import { useLocalSearchParams } from "expo-router";
import { MOVE_MODES, MoveScreen } from "../src/features/finance/MoveScreen";

export default function MoveRoute() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
  return <MoveScreen id={id} mode={MOVE_MODES.find((item) => item === mode) ?? "deposit"} />;
}
