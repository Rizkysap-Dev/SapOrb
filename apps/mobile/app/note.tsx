import { useLocalSearchParams } from "expo-router";
import { NoteScreen } from "../src/features/growth/NoteScreen";

export default function NoteRoute() {
  const { id, title, subjectId } = useLocalSearchParams<{
    id?: string;
    title?: string;
    subjectId?: string;
  }>();
  return <NoteScreen id={id} title={title} subjectId={subjectId} />;
}
