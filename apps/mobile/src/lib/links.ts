import * as Linking from "expo-linking";
import { Platform } from "react-native";

/**
 * Endereço para onde os links dos e-mails devolvem o usuário: no navegador, a própria página;
 * no celular, o esquema do app (barber://...). A API só aceita destinos em TRUSTED_ORIGINS.
 */
export function appUrl(path: string): string {
  if (Platform.OS === "web" && typeof window !== "undefined") return `${window.location.origin}${path}`;
  return Linking.createURL(path);
}
