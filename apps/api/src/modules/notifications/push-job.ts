import type { Job } from "pg-boss";
import type pg from "pg";
import type { Logger } from "pino";
import { z } from "zod";
import { PermanentPushError, type PushSender } from "../../infra/push/types.js";

const pushJobSchema = z.object({
  eventId: z.string(),
  userIds: z.array(z.uuid()).min(1).max(200),
  app: z.enum(["gestao", "cliente"]),
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(400),
  url: z.string().max(300).optional(),
});
export type PushJobData = z.infer<typeof pushJobSchema>;

/**
 * Fila `push` (ADR-052): busca os aparelhos das contas no momento do envio (quem saiu da conta
 * ou trocou de aparelho não recebe) e manda pelo serviço da Expo. Aparelho que desinstalou o app
 * (DeviceNotRegistered) tem o token apagado. Payload inválido é descartado (não repete).
 */
export function makePushHandler(deps: { sender: PushSender; pool: pg.Pool; log: Pick<Logger, "info" | "error" | "warn"> }) {
  return async (jobs: Job<PushJobData>[]): Promise<void> => {
    for (const job of jobs) {
      const parsed = pushJobSchema.safeParse(job.data);
      if (!parsed.success) {
        deps.log.error({ jobId: job.id, issues: parsed.error.issues }, "push: payload inválido, descartado");
        continue;
      }
      const p = parsed.data;
      const { rows } = await deps.pool.query<{ token: string }>(`select token from push_tokens where user_id = any($1::uuid[]) and app = $2`, [p.userIds, p.app]);
      if (!rows.length) continue;
      const messages = rows.map((r) => ({
        to: r.token,
        title: p.title,
        body: p.body,
        sound: "default" as const,
        channelId: "default",
        ...(p.url ? { data: { url: p.url } } : {}),
      }));
      try {
        const tickets = await deps.sender.send(messages);
        const gone = tickets.flatMap((t, i) => (t.status === "error" && t.details?.error === "DeviceNotRegistered" ? [messages[i]!.to] : []));
        if (gone.length) await deps.pool.query(`delete from push_tokens where token = any($1::text[])`, [gone]);
        const failed = tickets.filter((t) => t.status === "error").length;
        deps.log.info({ jobId: job.id, eventId: p.eventId, sent: messages.length, failed, removed: gone.length }, "push enviado");
      } catch (err) {
        if (err instanceof PermanentPushError) {
          deps.log.error({ jobId: job.id, err: err.message }, "push: falha permanente, descartado");
          continue;
        }
        throw err;
      }
    }
  };
}
