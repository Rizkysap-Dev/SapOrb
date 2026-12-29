import { useLocalSearchParams } from "expo-router";
import { AgendaItemScreen } from "../src/features/growth/AgendaItemScreen";

export default function AgendaItemRoute() {
  const { id, date, weekday } = useLocalSearchParams<{ id?: string; date?: string; weekday?: string }>();
  return <AgendaItemScreen id={id} date={date} weekday={weekday} />;
}
