import { Stack } from "expo-router";
import { colors } from "@/ui";

export default function FinanceStack() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    />
  );
}
