import type { ApiErrorBody, OrganizationOutput } from "@barber/shared";
import { API_URL } from "./auth";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function api<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { credentials: "include", headers: { Accept: "application/json" } });
  const body: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const err = (body as ApiErrorBody | undefined)?.error;
    throw new ApiError(res.status, err?.code ?? "UNKNOWN", err?.message ?? "Erro inesperado");
  }
  return body as T;
}

export const adminApi = {
  organizations: () => api<{ organizations: OrganizationOutput[] }>("/v1/admin/organizations"),
};
