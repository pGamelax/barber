import { PermanentPushError, type PushMessage, type PushSender, type PushTicket } from "./types.js";

const URL = "https://exp.host/--/api/v2/push/send";
const CHUNK = 100; // limite por requisição do serviço da Expo

/**
 * Envio pelo serviço de push da Expo (ADR-052), por HTTP, sem SDK. 4xx (menos 429) é falha
 * permanente; 429, 5xx e rede são temporárias (a fila tenta de novo com espera crescente).
 */
export class ExpoPushSender implements PushSender {
  constructor(
    private readonly accessToken?: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(messages: PushMessage[]): Promise<PushTicket[]> {
    const tickets: PushTicket[] = [];
    for (let i = 0; i < messages.length; i += CHUNK) {
      const res = await this.fetchImpl(URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...(this.accessToken ? { authorization: `Bearer ${this.accessToken}` } : {}),
        },
        body: JSON.stringify(messages.slice(i, i + CHUNK)),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new PermanentPushError(`push: ${res.status} ${text.slice(0, 200)}`);
        throw new Error(`push: ${res.status} ${text.slice(0, 200)}`);
      }
      const json = (await res.json()) as { data?: PushTicket[] };
      tickets.push(...(json.data ?? []));
    }
    return tickets;
  }
}
