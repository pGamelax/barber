import { expoClient } from "@better-auth/expo/client";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";
import { API_URL, APP_SCHEME } from "./config";

/**
 * Cliente Better Auth do app do cliente (mesma conta da gestão, ADR-040). No celular a sessão
 * fica no SecureStore; no navegador, em cookie httpOnly da API.
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  basePath: "/v1/auth",
  fetchOptions: { credentials: "include" },
  plugins: [expoClient({ scheme: APP_SCHEME, storagePrefix: "barber-cliente", storage: SecureStore })],
});
