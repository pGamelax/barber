/** Migration não aplicada (tabela inexistente) vira mensagem clara, não "Erro interno". */
import { afterAll, beforeAll, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

it("tabela ausente → 503 DATABASE_OUTDATED com a instrução de migrar", async () => {
  const owner = await signUp(app);
  const org = await createOrg(app, owner.cookie);
  await su.query(`alter table booking_idempotency rename to booking_idempotency_old`);
  try {
    // Uma rota que não depende da tabela segue funcionando…
    expect((await app.inject({ url: `/v1/orgs/${org.id}/team`, headers: { cookie: owner.cookie } })).statusCode).toBe(200);
    // …e a que depende explica o que fazer.
    await su.query(`alter table business_hours rename to business_hours_old`);
    const res = await app.inject({ url: `/v1/orgs/${org.id}/schedule`, headers: { cookie: owner.cookie } });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toMatchObject({ code: "DATABASE_OUTDATED", message: expect.stringContaining("pnpm db:migrate") });
  } finally {
    await su.query(`alter table if exists business_hours_old rename to business_hours`);
    await su.query(`alter table booking_idempotency_old rename to booking_idempotency`);
  }
});
