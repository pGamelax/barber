import { expoClient } from "@better-auth/expo/client";
import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";
import { API_URL, APP_SCHEME } from "./config";

/**
 * Cliente Better Auth. No celular, a sessão fica no SecureStore (criptografado pelo sistema).
 * No navegador, fica em cookie httpOnly da API (o JavaScript da página não lê o token).
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  basePath: "/v1/auth",
  fetchOptions: { credentials: "include" },
  plugins: [
    expoClient({ scheme: APP_SCHEME, storagePrefix: "barber", storage: SecureStore }),
    twoFactorClient(),
  ],
});
