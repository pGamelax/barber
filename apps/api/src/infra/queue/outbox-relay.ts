import type { PgBoss } from "pg-boss";
import type pg from "pg";
import type { Logger } from "pino";
import { EVENT_ROUTES } from "./queues.js";

interface OutboxRow {
  id: string;
  event_type: string;
  payload: Record<string, unknown>;
}

/**
 * Entrega eventos pendentes do outbox às filas (ADR-028).
 *
 * Fila e outbox estão no mesmo PostgreSQL, então o job é criado **na mesma transação** que marca
 * o evento como despachado (`boss.send` com `db` = esta conexão): ou os dois acontecem, ou nenhum.
 * Um evento nunca vira dois jobs e nunca se perde. `FOR UPDATE SKIP LOCKED` permite mais de um
 * relay rodando ao mesmo tempo sem disputa.
 *
 * Retorna quantos eventos foram processados.
 */
export async function relayOutboxOnce(
  pool: pg.Pool,
  boss: PgBoss,
  log: Pick<Logger, "error">,
  batchSize = 50,
): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<OutboxRow>(
      `select id::text, event_type, payload
         from outbox_events
        where dispatched_at is null and available_at <= now()
        order by id
        limit $1
        for update skip locked`,
      [batchSize],
    );
    const db = { executeSql: (text: string, values?: unknown[]) => client.query(text, values) };
    const dispatched: string[] = [];
    const unknown: string[] = [];

    for (const ev of rows) {
      if (!(ev.event_type in EVENT_ROUTES)) {
        unknown.push(ev.id);
        continue;
      }
      const queue = EVENT_ROUTES[ev.event_type];
      if (queue) {
        await boss.send(queue, { ...ev.payload, eventId: ev.id, eventType: ev.event_type }, { db, singletonKey: `outbox:${ev.id}` });
      }
      dispatched.push(ev.id);
    }

    if (dispatched.length > 0) {
      await client.query(`update outbox_events set dispatched_at = now(), attempts = attempts + 1 where id = any($1::bigint[])`, [
        dispatched,
      ]);
    }
    if (unknown.length > 0) {
      // Tipo sem rota é erro de programação: não descarta, adia 1 h e alerta.
      log.error({ eventIds: unknown }, "outbox: tipo de evento sem rota em EVENT_ROUTES");
      await client.query(
        `update outbox_events set attempts = attempts + 1, available_at = now() + interval '1 hour' where id = any($1::bigint[])`,
        [unknown],
      );
    }
    await client.query("commit");
    return rows.length;
  } catch (err) {
    await client.query("rollback").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Laço do relay: drena em lotes; quando não há mais nada, espera `idleMs`. */
export function startOutboxRelay(
  pool: pg.Pool,
  boss: PgBoss,
  log: Pick<Logger, "error">,
  opts: { idleMs?: number; batchSize?: number } = {},
): { stop: () => Promise<void> } {
  const idleMs = opts.idleMs ?? 1000;
  const batchSize = opts.batchSize ?? 50;
  let running = true;
  let wake: (() => void) | undefined;

  const loop = (async () => {
    while (running) {
      let processed = 0;
      try {
        processed = await relayOutboxOnce(pool, boss, log, batchSize);
      } catch (err) {
        log.error({ err }, "outbox: falha no relay");
      }
      if (processed < batchSize && running) {
        await new Promise<void>((resolve) => {
          wake = resolve;
          setTimeout(resolve, idleMs);
        });
      }
    }
  })();

  return {
    stop: async () => {
      running = false;
      wake?.();
      await loop;
    },
  };
}
