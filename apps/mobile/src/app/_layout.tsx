import {
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
  useFonts,
} from "@expo-google-fonts/space-grotesk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { registerPush, usePushTaps } from "@/features/push";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { authClient } from "@/lib/auth-client";
import { colors, KeyboardRoot } from "@/ui";

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
      }),
  );
  return (
    <SafeAreaProvider>
      <KeyboardRoot>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="light" />
          <RootNavigator />
        </QueryClientProvider>
      </KeyboardRoot>
    </SafeAreaProvider>
  );
}

/**
 * Rotas protegidas no cliente (Stack.Protected). A segurança de verdade está na API:
 * isto só decide qual tela mostrar.
 */
function RootNavigator() {
  const { data: session, isPending } = authClient.useSession();
  useEffect(() => {
    if (session && session.user.emailVerified === false) void authClient.signOut();
  }, [session]);
  // Push (ADR-052): ao entrar, pede a permissão e registra o aparelho para esta conta.
  usePushTaps();
  const pushUser = session?.user.emailVerified ? session.user.id : null;
  useEffect(() => {
    if (pushUser) void registerPush({ ask: true });
  }, [pushUser]);
  // Fonte dos títulos (ADR-041). Se falhar, segue com a fonte do sistema.
  const [fontsLoaded, fontError] = useFonts({
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });
  const fontsReady = fontsLoaded || !!fontError;
  // Só mostra o carregamento na primeira leitura da sessão. Depois disso, recargas da sessão
  // (login, cadastro, saída) não podem desmontar a navegação, senão a pilha volta ao início.
  const loadedOnce = useRef(false);
  if (!isPending) loadedOnce.current = true;
  if ((isPending && !loadedOnce.current) || !fontsReady) {
    return (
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
    );
  }
  // Só conta como logado com o e-mail confirmado. Uma sessão sem confirmação (aberta quando a
  // exigência estava desligada) é encerrada: entrar de novo leva à tela de confirmar o e-mail.
  const unverified = !!session && session.user.emailVerified === false;
  const signedIn = !!session && !unverified;
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Protected guard={signedIn} redirectTo="/entrar">
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo="/">
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* Link do e-mail de redefinição: precisa abrir com ou sem sessão. */}
      <Stack.Screen name="nova-senha" />
      {/* Link do convite da equipe: com sessão aceita; sem sessão guarda o token e pede login. */}
      <Stack.Screen name="convite" />
    </Stack>
  );
}
