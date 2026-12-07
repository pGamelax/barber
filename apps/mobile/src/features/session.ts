import { unregisterPush } from "@/features/push";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { authClient } from "@/lib/auth-client";

/** Sai da conta e limpa os dados em cache (a próxima pessoa no aparelho não vê nada). */
export function useSignOut() {
  const qc = useQueryClient();
  return async () => {
    await unregisterPush();
    qc.clear();
    await authClient.signOut();
  };
}

/** Volta para a tela anterior; aberta direto pelo endereço, vai para o início. */
export function goBack(fallback = "/") {
  if (router.canGoBack()) router.back();
  else router.replace(fallback as never);
}
