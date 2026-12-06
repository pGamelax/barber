import {
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
  useFonts,
} from "@expo-google-fonts/space-grotesk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors, KeyboardRoot } from "@/ui";

/**
 * App do cliente (ADR-043): a página da barbearia abre sem login; a conta só é pedida na hora
 * de confirmar o agendamento. A segurança está na API.
 */
export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
      }),
  );
  const [fontsLoaded, fontError] = useFonts({
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });
  return (
    <SafeAreaProvider>
      <KeyboardRoot>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="light" />
          {fontsLoaded || fontError ? (
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.bg },
              }}
            />
          ) : (
            <View
              style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.bg,
              }}
            >
              <ActivityIndicator color={colors.accent} />
            </View>
          )}
        </QueryClientProvider>
      </KeyboardRoot>
    </SafeAreaProvider>
  );
}
