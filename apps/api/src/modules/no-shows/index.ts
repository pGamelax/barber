import { sql } from "drizzle-orm";
import type { Tx } from "../../infra/db/context.js";

/**
 * Controle de faltas (P-35). O contador mostra todas as faltas do cliente na barbearia; o
 * bloqueio do agendamento online (opcional, `organizations.no_show_block_threshold`) conta só as
 * dos últimos 90 dias e depois da última liberação pelo dono (`customers.no_show_forgiven_at`).
 * Agendamento feito pela equipe nunca é bloqueado.
 */
export const NO_SHOW_WINDOW_DAYS = 90;

/** Total de faltas por cliente (ids da mesma barbearia, contexto RLS da barbearia). */
export async function noShowCounts(tx: Tx, customerIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!customerIds.length) return out;
  const { rows } = await tx.execute<{ customer_id: string; n: number }>(sql`
    select customer_id, count(*)::int as n
      from appointments
     where status = 'no_show' and customer_id = any(${`{${[...new Set(customerIds)].join(",")}}`}::uuid[])
     group by customer_id`);
  for (const r of rows) out.set(r.customer_id, Number(r.n));
  return out;
}

/** Faltas que contam para o bloqueio: últimos 90 dias, depois da última liberação. */
export async function recentNoShows(tx: Tx, customerIds: string[]): Promise<number> {
  if (!customerIds.length) return 0;
  const { rows } = await tx.execute<{ n: number }>(sql`
    select count(*)::int as n
      from appointments a
      join customers c on c.id = a.customer_id and c.organization_id = a.organization_id
     where a.status = 'no_show'
       and a.customer_id = any(${`{${[...new Set(customerIds)].join(",")}}`}::uuid[])
       and a.starts_at > now() - make_interval(days => ${NO_SHOW_WINDOW_DAYS})
       and (c.no_show_forgiven_at is null or a.starts_at > c.no_show_forgiven_at)`);
  return Number(rows[0]?.n ?? 0);
}

export function isBlocked(threshold: number, recent: number) {
  return threshold > 0 && recent >= threshold;
}
