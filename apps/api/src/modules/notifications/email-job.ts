import type { Job } from "pg-boss";
import type { Logger } from "pino";
import {
  emailJobSchema,
  renderEmail,
  type MailLinks,
} from "../../infra/mail/templates.js";
import { PermanentMailError, type MailSender } from "../../infra/mail/types.js";

export interface EmailJobData {
  eventId: string;
  template: string;
  to: string;
  data: Record<string, unknown>;
}

/**
 * Processa a fila `email`. A chave de idempotência vem do id do evento no outbox:
 * se o job for repetido (falha de rede, reinício do worker), o Resend não envia de novo.
 * Erros permanentes (payload inválido, 4xx) não são repetidos.
 */
export function makeEmailHandler(deps: {
  sender: MailSender;
  appName: string;
  links?: MailLinks;
  log: Pick<Logger, "info" | "error" | "warn">;
}) {
  return async (jobs: Job<EmailJobData>[]): Promise<void> => {
    for (const job of jobs) {
      const parsed = emailJobSchema.safeParse(job.data);
      if (!parsed.success) {
        deps.log.error(
          {
            jobId: job.id,
            eventId: job.data.eventId,
            issues: parsed.error.issues,
          },
          "e-mail: payload inválido, descartado",
        );
        continue;
      }
      try {
        const message = renderEmail(parsed.data, deps.appName, deps.links);
        const { id } = await deps.sender.send(
          message,
          `outbox-${job.data.eventId}`,
        );
        deps.log.info(
          {
            jobId: job.id,
            eventId: job.data.eventId,
            template: parsed.data.template,
            providerId: id,
          },
          "e-mail enviado",
        );
      } catch (err) {
        if (err instanceof PermanentMailError) {
          deps.log.error(
            { jobId: job.id, eventId: job.data.eventId, err: err.message },
            "e-mail: falha permanente, descartado",
          );
          continue;
        }
        throw err; // temporário: a fila tenta de novo com backoff
      }
    }
  };
}
