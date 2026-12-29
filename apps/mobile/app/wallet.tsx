import { useLocalSearchParams } from "expo-router";
import { WalletScreen } from "../src/features/finance/WalletScreen";

export default function WalletRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <WalletScreen id={id} />;
}
