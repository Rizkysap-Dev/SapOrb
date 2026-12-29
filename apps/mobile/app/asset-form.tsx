import { useLocalSearchParams } from "expo-router";
import { ASSET_FORM_KINDS, AssetFormScreen } from "../src/features/finance/AssetFormScreen";

export default function AssetFormRoute() {
  const { kind, id } = useLocalSearchParams<{ kind?: string; id?: string }>();
  return <AssetFormScreen kind={ASSET_FORM_KINDS.find((item) => item === kind) ?? "goal"} id={id} />;
}
