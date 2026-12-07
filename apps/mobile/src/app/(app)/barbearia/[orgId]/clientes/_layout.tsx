import { Stack } from "expo-router";
import { colors } from "@/ui";

export default function CustomersStack() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}
