import { useLocalSearchParams } from "expo-router";
import { AssetScreen } from "../src/features/finance/AssetScreen";

export default function AssetRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AssetScreen id={id} />;
}
