import type { Database } from "../infra/db/client.js";
import type { Tx } from "../infra/db/context.js";
import { outboxEvents } from "../infra/db/schema/index.js";
import type { EmailJob } from "../infra/mail/templates.js";

/**
 * Agenda um e-mail gravando um evento no outbox (ARCHITECTURE §7). A API nunca envia e-mail
 * diretamente: o worker lê o outbox e entrega à fila `email`. Pode participar de uma transação
 * de negócio (passe `tx`) para o e-mail só existir se a operação for confirmada.
 */
export async function enqueueEmail(dbOrTx: Database | Tx, email: EmailJob, organizationId?: string): Promise<void> {
  await dbOrTx.insert(outboxEvents).values({
    organizationId: organizationId ?? null,
    eventType: "email.send",
    payload: email,
  });
}
