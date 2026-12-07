import { randomUUID } from "node:crypto";
import pg from "pg";
import { testUrls } from "./env.js";

/** Conexão de superusuário: semeia dados ignorando RLS. Nunca usada pelo código da aplicação. */
export function superuserPool(): pg.Pool {
  return new pg.Pool({ connectionString: testUrls.superuser, max: 4 });
}

export function appPool(max = 25): pg.Pool {
  return new pg.Pool({ connectionString: testUrls.app, max });
}

let seq = 0;
const unique = () => `${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function seedUser(su: pg.Pool, overrides: { email?: string; twoFactorEnabled?: boolean } = {}) {
  const id = randomUUID();
  await su.query(
    `insert into users (id, name, email, email_verified, two_factor_enabled) values ($1, $2, $3, true, $4)`,
    [id, "Usuário Teste", overrides.email ?? `u-${unique()}@teste.dev`, overrides.twoFactorEnabled ?? false],
  );
  return id;
}

export interface SeededOrg {
  orgId: string;
  ownerId: string;
  barberId: string;
  customerId: string;
  serviceId: string;
}

/** Organização completa: owner, barbeiro, serviço, cliente e trial. */
export async function seedOrg(
  su: pg.Pool,
  opts: { published?: boolean; trialEndsAt?: Date; status?: "active" | "suspended" } = {},
): Promise<SeededOrg> {
  const ownerId = await seedUser(su);
  const orgId = randomUUID();
  await su.query(
    `insert into organizations (id, slug, name, is_published, status) values ($1, $2, 'Barbearia Teste', $3, $4)`,
    [orgId, `org-${unique()}`, opts.published ?? false, opts.status ?? "active"],
  );
  await su.query(
    `insert into organization_members (organization_id, user_id, role) values ($1, $2, 'owner')`,
    [orgId, ownerId],
  );
  await su.query(
    `insert into subscriptions (organization_id, status, trial_ends_at) values ($1, 'trialing', $2)`,
    [orgId, opts.trialEndsAt ?? new Date(Date.now() + 14 * 864e5)],
  );
  const barberId = randomUUID();
  await su.query(`insert into barbers (id, organization_id, display_name) values ($1, $2, 'Barbeiro')`, [
    barberId,
    orgId,
  ]);
  const serviceId = randomUUID();
  await su.query(
    `insert into services (id, organization_id, name, duration_minutes, price_cents) values ($1, $2, 'Corte', 30, 5000)`,
    [serviceId, orgId],
  );
  const customerId = randomUUID();
  await su.query(`insert into customers (id, organization_id, full_name) values ($1, $2, 'Cliente')`, [
    customerId,
    orgId,
  ]);
  // Convite e serviço do barbeiro, para que todas as tabelas de tenant tenham linhas.
  await su.query(`insert into barber_services (barber_id, service_id, organization_id) values ($1, $2, $3)`, [barberId, serviceId, orgId]);
  await su.query(
    `insert into organization_invitations (organization_id, email, name, role, token_hash, invited_by, expires_at)
     values ($1, $2, 'Convidado', 'barber', $3, $4, now() + interval '7 days')`,
    [orgId, `conv-${unique()}@teste.dev`, `hash-${unique()}`, ownerId],
  );
  // Horários: funcionamento, jornada do barbeiro e uma folga.
  await su.query(`insert into business_hours (organization_id, weekday, opens_at, closes_at) values ($1, 1, '09:00', '18:00')`, [orgId]);
  await su.query(`insert into barber_availability (organization_id, barber_id, weekday, starts_at, ends_at) values ($1, $2, 1, '10:00', '17:00')`, [orgId, barberId]);
  await su.query(
    `insert into availability_exceptions (organization_id, barber_id, starts_at, ends_at, created_by) values ($1, $2, now() + interval '400 days', now() + interval '401 days', $3)`,
    [orgId, barberId, ownerId],
  );
  // Um agendamento distante no futuro, para que todas as tabelas de tenant tenham linhas.
  const far = new Date(Date.now() + 365 * 864e5);
  const appt = await su.query(
    `insert into appointments (organization_id, barber_id, customer_id, source, status, starts_at, ends_at, blocked_until, total_price_cents)
     values ($1, $2, $3, 'manual', 'confirmed', $4, $5, $5, 5000) returning id`,
    [orgId, barberId, customerId, far, new Date(far.getTime() + 30 * 6e4)],
  );
  await su.query(
    `insert into appointment_services (appointment_id, organization_id, service_id, position, service_name, duration_minutes, buffer_after_minutes, price_cents)
     values ($1, $2, $3, 0, 'Corte', 30, 0, 5000)`,
    [appt.rows[0].id, orgId, serviceId],
  );
  await su.query(`insert into media_files (organization_id, content_type, bytes, sha256, created_by) values ($1, 'image/png', decode(repeat('00', 200), 'hex'), 'x', $2)`, [orgId, ownerId]);
  await su.query(`insert into booking_idempotency (organization_id, user_id, key, appointment_id) values ($1, $2, $3, $4)`, [
    orgId,
    ownerId,
    `seed-key-${unique()}`,
    appt.rows[0].id,
  ]);
  // Caixa (ADR-054): um recebimento e um fechamento.
  await su.query(
    `insert into payments (organization_id, appointment_id, barber_id, customer_id, method, gross_cents, amount_cents, received_by)
     values ($1, $2, $3, $4, 'pix', 5000, 5000, $5)`,
    [orgId, appt.rows[0].id, barberId, customerId, ownerId],
  );
  await su.query(
    `insert into cash_closings (organization_id, date, totals, expected_cash_cents, counted_cash_cents, closed_by) values ($1, current_date, '{}', 0, 0, $2)`,
    [orgId, ownerId],
  );
  return { orgId, ownerId, barberId, customerId, serviceId };
}

export type Scope = "tenant" | "self" | "customer" | "public" | "admin";

/** Executa SQL como barber_app com contexto RLS, exatamente como withDbContext faz. */
export async function asApp<T>(
  pool: pg.Pool,
  ctx: { scope?: Scope; orgId?: string; userId?: string } | null,
  fn: (c: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    if (ctx) {
      await client.query(
        `select set_config('app.user_id', $1, true), set_config('app.org_id', $2, true), set_config('app.scope', $3, true)`,
        [ctx.userId ?? "", ctx.orgId ?? "", ctx.scope ?? ""],
      );
    }
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}
