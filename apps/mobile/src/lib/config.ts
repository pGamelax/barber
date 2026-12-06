import Constants from "expo-constants";
import { Platform } from "react-native";

/**
 * URL da API. Em produção vem de EXPO_PUBLIC_API_URL (valor público, embutido no app).
 * Em desenvolvimento, se ela apontar para localhost (ou não existir), o app descobre o
 * computador sozinho: no navegador usa o mesmo endereço da página; no celular, o IP que o
 * Expo usou para entregar o app. Assim web e celular funcionam juntos, sem editar o .env.
 */
const DEV_API_PORT = 3333;

function devApiUrl(): string {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:${DEV_API_PORT}`;
  }
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  return `http://${host || "localhost"}:${DEV_API_PORT}`;
}

const fromEnv = process.env.EXPO_PUBLIC_API_URL;
const envIsLocal =
  !fromEnv || /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(fromEnv);

export const API_URL = (
  __DEV__ && envIsLocal ? devApiUrl() : (fromEnv ?? "http://localhost:3333")
).replace(/\/$/, "");
export const APP_SCHEME = "barber";

/** Endereço da foto de um profissional (GET /v1/media/:id, ADR-046). */
export const photoUrl = (id: string | null | undefined) =>
  id ? `${API_URL}/v1/media/${id}` : null;

/**
 * Link que o dono compartilha (`/s/<slug>`, ADR-048): a API mostra a prévia para WhatsApp/redes e
 * leva ao app do cliente. Em produção, EXPO_PUBLIC_SHARE_URL aponta para o domínio público.
 */
export const shareUrl = (slug: string) =>
  `${(process.env.EXPO_PUBLIC_SHARE_URL ?? API_URL).replace(/\/$/, "")}/s/${slug}`;
