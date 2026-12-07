import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { api } from "@/lib/api";
import { getItem, removeItem, setItem } from "@/lib/device-store";

/**
 * Push no celular (ADR-052). Precisa do projeto no EAS (projectId no app.json) e de um
 * development build: o Expo Go não recebe push desde o SDK 53. Sem isso, tudo aqui vira nada,
 * sem erro para a pessoa. Na web não há push.
 */
const APP = "cliente" as const;
const KEY = "barber.push.token";
const native = Platform.OS === "ios" || Platform.OS === "android";

if (native) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/**
 * Pede permissão (se ainda não pediu) e registra o aparelho para a conta logada.
 * `ask: false` só registra se a permissão já foi dada (não abre o pedido do sistema).
 */
export async function registerPush(opts: { ask: boolean }): Promise<"ok" | "denied" | "unavailable"> {
  const id = projectId();
  if (!native || !id) return "unavailable";
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", { name: "Avisos", importance: Notifications.AndroidImportance.HIGH });
    }
    const current = await Notifications.getPermissionsAsync();
    let status = current.status;
    if (status !== "granted" && opts.ask && current.canAskAgain) status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") return "denied";
    const token = (await Notifications.getExpoPushTokenAsync({ projectId: id })).data;
    await api("/v1/me/push-tokens", { method: "POST", body: { token, app: APP, platform: Platform.OS } });
    await setItem(KEY, token);
    return "ok";
  } catch {
    // Expo Go no Android, simulador sem serviço de push, sem rede: fica sem push.
    return "unavailable";
  }
}

/** Ao sair da conta: este aparelho deixa de receber os avisos dela. */
export async function unregisterPush(): Promise<void> {
  const token = await getItem(KEY);
  if (!token) return;
  try {
    await api("/v1/me/push-tokens", { method: "DELETE", body: { token } });
  } catch {
    /* sem rede: o token some quando outra conta registrar o aparelho */
  }
  await removeItem(KEY);
}

/** Tocar no aviso abre a tela dele (ex.: a agenda do dia). */
export function usePushTaps(): void {
  useEffect(() => {
    if (!native) return;
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const url = r.notification.request.content.data?.url;
      if (typeof url === "string" && url.startsWith("/")) router.push(url as never);
    });
    return () => sub.remove();
  }, []);
}
