import { PermanentMailError, type MailMessage, type MailSender } from "./types.js";

const RESEND_URL = "https://api.resend.com/emails";

/**
 * Adaptador do Resend (P-27) pela API HTTP, sem SDK: uma chamada `POST /emails` com
 * `Authorization: Bearer` e `Idempotency-Key`. Erros 4xx (exceto 429) são permanentes;
 * 429/5xx/rede são temporários e a fila tenta de novo.
 */
export class ResendMailSender implements MailSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: MailMessage, idempotencyKey: string): Promise<{ id: string }> {
    const res = await this.fetchImpl(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey.slice(0, 256),
      },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (res.ok) {
      const body = (await res.json()) as { id?: string };
      return { id: body.id ?? "" };
    }
    // O corpo de erro do Resend não contém o conteúdo do e-mail; seguro para log.
    const detail = await res.text().catch(() => "");
    const msg = `Resend respondeu ${res.status}: ${detail.slice(0, 300)}`;
    if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new PermanentMailError(msg);
    throw new Error(msg);
  }
}
