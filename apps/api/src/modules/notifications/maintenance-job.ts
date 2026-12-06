import type pg from "pg";
import type { Logger } from "pino";

/** Retenção de eventos já despachados do outbox (contêm e-mail/links; não guardar além do necessário). */
export const OUTBOX_RETENTION_DAYS = 30;

/**
 * Limpeza diária (fila `maintenance`): outbox despachado antigo, sessões expiradas e
 * tokens de verificação vencidos. Idempotente: rodar duas vezes não causa efeito extra.
 */
export async function runMaintenance(pool: pg.Pool, log: Pick<Logger, "info">): Promise<Record<string, number>> {
  const outbox = await pool.query(
    `delete from outbox_events where dispatched_at < now() - make_interval(days => $1)`,
    [OUTBOX_RETENTION_DAYS],
  );
  const sessions = await pool.query(`delete from sessions where expires_at < now()`);
  const verifications = await pool.query(`delete from verifications where expires_at < now()`);
  const result = {
    outboxEvents: outbox.rowCount ?? 0,
    sessions: sessions.rowCount ?? 0,
    verifications: verifications.rowCount ?? 0,
  };
  log.info(result, "manutenção concluída");
  return result;
}
