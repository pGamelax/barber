import { Platform } from "react-native";
import type { ApiErrorBody, ErrorCode } from "@barber/shared";
import { authClient } from "./auth-client";
import { API_URL } from "./config";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "NETWORK_ERROR" | "UNKNOWN",
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Chamada à API do domínio (/v1/...). Envia a sessão: no navegador pelo cookie; no celular,
 * pelo cabeçalho Cookie montado a partir do SecureStore.
 */
export async function api<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...init.headers };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (Platform.OS !== "web") {
    const cookie = await authClient.getCookie();
    if (cookie) headers.Cookie = cookie;
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: Platform.OS === "web" ? "include" : "omit",
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Sem conexão com o servidor. Verifique sua internet.");
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const json: unknown = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const err = (json as ApiErrorBody | undefined)?.error;
    throw new ApiError(res.status, err?.code ?? "UNKNOWN", err?.message ?? "Algo deu errado. Tente de novo.");
  }
  return json as T;
}
