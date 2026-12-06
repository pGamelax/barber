import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Pequenos valores guardados só no aparelho (SecureStore no celular, localStorage no
 * navegador). Nada aqui é segredo de servidor; falhas viram "sem valor".
 */
export async function getItem(key: string): Promise<string | null> {
  try {
    return Platform.OS === "web" ? localStorage.getItem(key) : await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function setItem(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === "web") localStorage.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  } catch {
    /* sem armazenamento: o valor simplesmente não persiste */
  }
}

export async function removeItem(key: string): Promise<void> {
  try {
    if (Platform.OS === "web") localStorage.removeItem(key);
    else await SecureStore.deleteItemAsync(key);
  } catch {
    /* idem */
  }
}
