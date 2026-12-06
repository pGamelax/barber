import type { CepLookupOutput } from "@barber/shared";
import { api } from "@/lib/api";

/** Busca o endereço pelo CEP na nossa API (que consulta ViaCEP/BrasilAPI). */
export function lookupCep(digits: string): Promise<CepLookupOutput> {
  return api<CepLookupOutput>(`/v1/cep/${digits}`);
}
