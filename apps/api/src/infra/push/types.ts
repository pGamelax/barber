/** Mensagem para o serviço de push da Expo (ADR-052). */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: "default";
  channelId?: string;
}

/** Resultado por mensagem, na mesma ordem do envio. */
export type PushTicket = { status: "ok"; id: string } | { status: "error"; message: string; details?: { error?: string } };

export interface PushSender {
  send(messages: PushMessage[]): Promise<PushTicket[]>;
}

/** Falha que não adianta repetir (ex.: requisição inválida). */
export class PermanentPushError extends Error {
  override name = "PermanentPushError";
}
