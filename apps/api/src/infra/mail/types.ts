export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface MailSender {
  /**
   * Envia um e-mail. `idempotencyKey` identifica exatamente um envio: retentativas com a mesma
   * chave não duplicam a mensagem (Resend deduplica por 24 h).
   */
  send(message: MailMessage, idempotencyKey: string): Promise<{ id: string }>;
}

/** Falha que não adianta repetir (ex.: endereço inválido, chave de API inválida). */
export class PermanentMailError extends Error {
  override name = "PermanentMailError";
}
