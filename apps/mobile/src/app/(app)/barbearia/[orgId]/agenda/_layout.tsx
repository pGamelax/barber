import { Stack } from "expo-router";
import { colors } from "@/ui";

export default function AgendaStack() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}
