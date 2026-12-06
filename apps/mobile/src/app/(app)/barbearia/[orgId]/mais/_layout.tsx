import { Stack } from "expo-router";
import { colors } from "@/ui";

export default function TabStack() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}
