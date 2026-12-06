/**
 * Concede SUPER_ADMIN a um usuário existente (bootstrap do primeiro administrador).
 * Roda na máquina de quem opera a plataforma, com a credencial do migrator — nunca pela API.
 *
 *   MIGRATOR_DATABASE_URL=... pnpm --filter @barber/api admin:grant pessoa@exemplo.com
 *
 * O usuário ainda precisa ativar 2FA para usar o painel (requirePlatformAdmin).
 */
import pg from "pg";
import { isMain } from "../shared/is-main.js";

export async function grantPlatformAdmin(connectionString: string, email: string): Promise<{ userId: string; created: boolean }> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query("begin");
    const user = await client.query<{ id: string }>(
      `select id from users where lower(email) = lower($1) and deleted_at is null`,
      [email],
    );
    const userId = user.rows[0]?.id;
    if (!userId) throw new Error(`Usuário não encontrado: ${email}. A pessoa precisa criar a conta antes.`);
    const ins = await client.query(
      `insert into platform_admins (user_id) values ($1) on conflict (user_id) do nothing`,
      [userId],
    );
    const created = (ins.rowCount ?? 0) > 0;
    if (created) {
      await client.query(
        `insert into audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
         values (null, 'platform_admin.grant', 'user', $1, '{"via":"cli"}')`,
        [userId],
      );
    }
    await client.query("commit");
    return { userId, created };
  } catch (err) {
    await client.query("rollback").catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}

if (isMain(import.meta.url)) {
  const url = process.env.MIGRATOR_DATABASE_URL;
  const email = process.argv[2];
  if (!url || !email) {
    console.error("Uso: MIGRATOR_DATABASE_URL=... pnpm --filter @barber/api admin:grant <email>");
    process.exit(1);
  }
  grantPlatformAdmin(url, email)
    .then(({ created }) => console.log(created ? `SUPER_ADMIN concedido a ${email}` : `${email} já era SUPER_ADMIN`))
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
