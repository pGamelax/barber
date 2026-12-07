/**
 * Cliente HTTP do Asaas (ADR-053), sem SDK. Base: sandbox `https://api-sandbox.asaas.com/v3`,
 * produção `https://api.asaas.com/v3`; chave no cabeçalho `access_token` e User-Agent obrigatório.
 * Valores em reais (número com 2 casas) na API do Asaas; aqui entram e saem em centavos.
 */
export interface AsaasPayment {
  id: string;
  status: string;
  dueDate: string;
  invoiceUrl: string | null;
}

export interface AsaasClient {
  createCustomer(input: { name: string; cpfCnpj: string; email: string; externalReference: string }): Promise<{ id: string }>;
  createSubscription(input: { customer: string; valueCents: number; nextDueDate: string; description: string; externalReference: string }): Promise<{ id: string }>;
  listSubscriptionPayments(subscriptionId: string): Promise<AsaasPayment[]>;
  updateSubscriptionValue(subscriptionId: string, valueCents: number, description: string): Promise<void>;
}

/** Erro do Asaas com a mensagem dele (ex.: CPF/CNPJ inválido) e o status HTTP. */
export class AsaasError extends Error {
  override name = "AsaasError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const BASE = { sandbox: "https://api-sandbox.asaas.com/v3", production: "https://api.asaas.com/v3" } as const;
const reais = (cents: number) => Math.round(cents) / 100;

export class HttpAsaasClient implements AsaasClient {
  constructor(
    private readonly apiKey: string,
    private readonly env: keyof typeof BASE,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetchImpl(`${BASE[this.env]}${path}`, {
      method,
      headers: { access_token: this.apiKey, "content-type": "application/json", accept: "application/json", "user-agent": "Barber/1.0 (Node.js)" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      const first = (json.errors as { description?: string }[] | undefined)?.[0]?.description;
      throw new AsaasError(res.status, first ?? `Asaas respondeu ${res.status}`);
    }
    return json as T;
  }

  async createCustomer(input: { name: string; cpfCnpj: string; email: string; externalReference: string }) {
    const r = await this.call<{ id: string }>("POST", "/customers", { ...input, notificationDisabled: false });
    return { id: r.id };
  }

  async createSubscription(input: { customer: string; valueCents: number; nextDueDate: string; description: string; externalReference: string }) {
    // UNDEFINED = "Pergunte ao cliente": a página de pagamento oferece Pix, boleto e cartão.
    const r = await this.call<{ id: string }>("POST", "/subscriptions", {
      customer: input.customer,
      billingType: "UNDEFINED",
      cycle: "MONTHLY",
      value: reais(input.valueCents),
      nextDueDate: input.nextDueDate,
      description: input.description,
      externalReference: input.externalReference,
    });
    return { id: r.id };
  }

  async listSubscriptionPayments(subscriptionId: string) {
    const r = await this.call<{ data?: { id: string; status: string; dueDate: string; invoiceUrl?: string }[] }>("GET", `/subscriptions/${encodeURIComponent(subscriptionId)}/payments`);
    return (r.data ?? []).map((p) => ({ id: p.id, status: p.status, dueDate: p.dueDate, invoiceUrl: p.invoiceUrl ?? null }));
  }

  async updateSubscriptionValue(subscriptionId: string, valueCents: number, description: string) {
    await this.call("PUT", `/subscriptions/${encodeURIComponent(subscriptionId)}`, { value: reais(valueCents), description, updatePendingPayments: true });
  }
}
