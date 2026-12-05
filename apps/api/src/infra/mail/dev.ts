import type { Logger } from "pino";
import type { MailMessage, MailSender } from "./types.js";

/**
 * Desenvolvimento local sem RESEND_API_KEY: não envia nada, só mostra no log do worker
 * o destinatário, o assunto e o texto (com os links de verificação/redefinição).
 * Proibido em produção (validação do worker-env).
 */
export class LogMailSender implements MailSender {
  readonly sent: { message: MailMessage; idempotencyKey: string }[] = [];
  constructor(private readonly log?: Pick<Logger, "info">) {}

  async send(message: MailMessage, idempotencyKey: string): Promise<{ id: string }> {
    this.sent.push({ message, idempotencyKey });
    this.log?.info({ to: message.to, subject: message.subject, text: message.text }, "e-mail (modo dev, não enviado)");
    return { id: `dev-${this.sent.length}` };
  }
}
