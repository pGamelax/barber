import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Convite aberto antes do login: guardamos o token para retomar depois de entrar ou
 * criar a conta (inclusive após confirmar o e-mail). Só no aparelho; some ao aceitar.
 */
const KEY = "barber.pending-invite";

export async function savePendingInvite(token: string) {
  if (Platform.OS === "web") {
    try {
      localStorage.setItem(KEY, token);
    } catch {
      /* navegador sem armazenamento: o usuário abre o link de novo */
    }
    return;
  }
  await SecureStore.setItemAsync(KEY, token);
}

export async function takePendingInvite(): Promise<string | null> {
  if (Platform.OS === "web") {
    try {
      const t = localStorage.getItem(KEY);
      localStorage.removeItem(KEY);
      return t;
    } catch {
      return null;
    }
  }
  const t = await SecureStore.getItemAsync(KEY);
  if (t) await SecureStore.deleteItemAsync(KEY);
  return t;
}
