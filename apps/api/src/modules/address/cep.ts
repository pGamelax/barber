import type { CepLocation, CepLookupOutput } from "@barber/shared";

/**
 * Busca de endereço por CEP com dois provedores públicos e gratuitos:
 * ViaCEP (principal) e BrasilAPI v2 (reserva). Resultado em cache na memória por 24 h,
 * inclusive "não encontrado" (por 1 h), para não repetir consultas.
 */
export type CepResult = { found: true; address: CepLookupOutput } | { found: false };

export class CepUnavailableError extends Error {
  override name = "CepUnavailableError";
}

interface Provider {
  name: string;
  /** Devolve o endereço, `null` se o CEP não existe, ou lança erro se o serviço falhou. */
  lookup(cep: string, fetchImpl: typeof fetch): Promise<CepLookupOutput | null>;
}

const TIMEOUT_MS = 4000;
const fmt = (cep: string) => `${cep.slice(0, 5)}-${cep.slice(5)}`;

export const viaCep: Provider = {
  name: "viacep",
  async lookup(cep, fetchImpl) {
    const res = await fetchImpl(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 400) return null; // formato recusado
    if (!res.ok) throw new Error(`viacep ${res.status}`);
    const body = (await res.json()) as Record<string, unknown>;
    if (body.erro === true || body.erro === "true") return null;
    if (typeof body.localidade !== "string" || typeof body.uf !== "string") throw new Error("viacep: resposta inesperada");
    return {
      cep: fmt(cep),
      street: String(body.logradouro ?? ""),
      district: String(body.bairro ?? ""),
      city: body.localidade,
      state: body.uf,
    };
  },
};

export const brasilApi: Provider = {
  name: "brasilapi",
  async lookup(cep, fetchImpl) {
    const res = await fetchImpl(`https://brasilapi.com.br/api/cep/v2/${cep}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`brasilapi ${res.status}`);
    const body = (await res.json()) as Record<string, unknown>;
    if (typeof body.city !== "string" || typeof body.state !== "string") throw new Error("brasilapi: resposta inesperada");
    return {
      cep: fmt(cep),
      street: String(body.street ?? ""),
      district: String(body.neighborhood ?? ""),
      city: body.city,
      state: body.state,
    };
  },
};

const DAY = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 5000;

export class CepService {
  private cache = new Map<string, { result: CepResult; expires: number }>();

  constructor(
    private readonly providers: Provider[] = [viaCep, brasilApi],
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  /** `cep` já com 8 dígitos. Lança CepUnavailableError se nenhum provedor respondeu. */
  async lookup(cep: string): Promise<CepResult> {
    const hit = this.cache.get(cep);
    if (hit && hit.expires > this.now()) return hit.result;

    let answered = false;
    for (const p of this.providers) {
      try {
        const address = await p.lookup(cep, this.fetchImpl);
        answered = true;
        if (address) return this.remember(cep, { found: true, address }, DAY);
        // Um provedor disse "não existe": confirma no próximo, que pode ter base mais nova.
      } catch {
        // Falha de rede/timeout/5xx: tenta o próximo.
      }
    }
    if (!answered) throw new CepUnavailableError("nenhum serviço de CEP respondeu");
    return this.remember(cep, { found: false }, DAY / 24);
  }

  private locations = new Map<string, { result: CepLocation | null; expires: number }>();

  /**
   * Coordenadas aproximadas do CEP (BrasilAPI v2, quando ela tem). `null` = CEP sem
   * coordenadas conhecidas. Lança CepUnavailableError se o serviço não respondeu.
   */
  async locate(cep: string): Promise<CepLocation | null> {
    const hit = this.locations.get(cep);
    if (hit && hit.expires > this.now()) return hit.result;
    let res: Response;
    try {
      res = await this.fetchImpl(`https://brasilapi.com.br/api/cep/v2/${cep}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new CepUnavailableError("brasilapi não respondeu");
    }
    if (!res.ok && res.status !== 404) throw new CepUnavailableError(`brasilapi ${res.status}`);
    let result: CepLocation | null = null;
    if (res.ok) {
      const body = (await res.json()) as { city?: unknown; state?: unknown; location?: { coordinates?: { latitude?: unknown; longitude?: unknown } } };
      const lat = Number(body.location?.coordinates?.latitude);
      const lng = Number(body.location?.coordinates?.longitude);
      if (typeof body.city === "string" && typeof body.state === "string" && Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
        result = { cep: fmt(cep), city: body.city, state: body.state, latitude: lat, longitude: lng };
      }
    }
    if (this.locations.size >= MAX_ENTRIES) {
      const oldest = this.locations.keys().next().value;
      if (oldest !== undefined) this.locations.delete(oldest);
    }
    this.locations.set(cep, { result, expires: this.now() + DAY });
    return result;
  }

  private remember(cep: string, result: CepResult, ttl: number): CepResult {
    if (this.cache.size >= MAX_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(cep, { result, expires: this.now() + ttl });
    return result;
  }
}
