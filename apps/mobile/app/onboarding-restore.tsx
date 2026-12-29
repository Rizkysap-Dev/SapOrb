import { useLocalSearchParams } from "expo-router";
import { OnboardingRestoreScreen } from "../src/features/backup/BackupScreens";

export default function OnboardingRestoreRoute() {
  const { language } = useLocalSearchParams<{ language?: string }>();
  return <OnboardingRestoreScreen language={language === "id" ? "id" : "en"} />;
}
