import {
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
  useFonts,
} from "@expo-google-fonts/space-grotesk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { registerPush, usePushTaps } from "@/features/push";
import { authClient } from "@/lib/auth-client";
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
          <UnverifiedSignOut />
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

/**
 * Sessão sem e-mail confirmado não vale: encerra (entrar de novo pede a confirmação).
 * Com sessão válida, registra o aparelho para push sem abrir o pedido do sistema (o pedido
 * aparece depois de agendar, na tela "pronto"). Tocar no aviso abre a tela dele.
 */
function UnverifiedSignOut() {
  const { data: session } = authClient.useSession();
  usePushTaps();
  const pushUser = session?.user.emailVerified ? session.user.id : null;
  useEffect(() => {
    if (session && session.user.emailVerified === false) void authClient.signOut();
  }, [session]);
  useEffect(() => {
    if (pushUser) void registerPush({ ask: false });
  }, [pushUser]);
  return null;
}
