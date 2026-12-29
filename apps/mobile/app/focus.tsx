import { useLocalSearchParams } from "expo-router";
import { FocusScreen } from "../src/features/growth/FocusScreen";

export default function FocusRoute() {
  const params = useLocalSearchParams<{
    title?: string;
    minutes?: string;
    agendaItemId?: string;
    subjectId?: string;
    missionId?: string;
  }>();
  return (
    <FocusScreen
      minutes={Number(params.minutes) || undefined}
      initial={{
        title: params.title ?? "",
        agendaItemId: params.agendaItemId ?? null,
        subjectId: params.subjectId ?? null,
        missionId: params.missionId ?? null,
      }}
    />
  );
}
