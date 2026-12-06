/**
 * Trava de horário duplicado (ADR-005): a constraint appointments_no_overlap é a garantia final.
 * Critério obrigatório: N reservas simultâneas no mesmo barbeiro/horário → exatamente 1 sucesso.
 */
import { ErrorCode } from "@barber/shared";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, createPool, type Database } from "../src/infra/db/client.js";
import { withDbContext } from "../src/infra/db/context.js";
import { insertAppointment } from "../src/modules/appointments/booking.js";
import { findPgError, mapDatabaseError } from "../src/shared/errors.js";
import { testUrls } from "./env.js";
import { seedOrg, superuserPool, type SeededOrg } from "./helpers.js";

const MIN = 60_000;
let su: pg.Pool;
let pool: pg.Pool;
let db: Database;
let A: SeededOrg;

beforeAll(async () => {
  su = superuserPool();
  pool = createPool(testUrls.app, 30);
  db = createDb(pool);
  A = await seedOrg(su);
});

afterAll(async () => {
  await pool.end();
  await su.end();
});

/** Grava um agendamento pelo caminho da API: barber_app + withDbContext + insertAppointment (trava por barbeiro). */
function book(org: SeededOrg, start: Date, minutes: number, opts: { barberId?: string; bufferMin?: number } = {}) {
  const end = new Date(start.getTime() + minutes * MIN);
  return withDbContext(db, { scope: "tenant", orgId: org.orgId }, (tx) =>
    insertAppointment(tx, {
      organizationId: org.orgId,
      barberId: opts.barberId ?? org.barberId,
      customerId: org.customerId,
      source: "manual",
      status: "confirmed",
      startsAt: start,
      endsAt: end,
      blockedUntil: new Date(end.getTime() + (opts.bufferMin ?? 0) * MIN),
      totalPriceCents: 5000,
    }),
  );
}

let dayOffset = 1;
/** Cada teste usa um dia diferente para não interferir nos outros. */
function nextSlot(hour = 14): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 30 + dayOffset++);
  d.setUTCHours(hour, 0, 0, 0);
  return d;
}

describe("reservas simultâneas", () => {
  it.each([1, 2, 3, 4, 5])("rodada %i: 30 reservas paralelas no mesmo horário → exatamente 1 sucesso, 29 SLOT_UNAVAILABLE, rápido", async () => {
    const start = nextSlot();
    // Diagnóstico de falha intermitente vista no CI (todas as 30 esperaram ~15 s): se algo
    // demorar mais de 3 s, registra no log o que cada conexão está esperando no banco.
    let snapshot: unknown[] | undefined;
    const watchdog = setTimeout(async () => {
      const { rows } = await su
        .query(
          `select a.pid, a.state, a.wait_event_type, a.wait_event, now() - a.xact_start as tx_age,
                  pg_blocking_pids(a.pid) as blocked_by, left(a.query, 80) as query
             from pg_stat_activity a
            where a.usename = 'barber_app' and a.datname = current_database()
            order by a.xact_start`,
        )
        .catch((e: unknown) => ({ rows: [{ erro: String(e) }] }));
      snapshot = rows;
      console.log("[diagnóstico concorrência] conexões após 3 s:", JSON.stringify(rows, null, 1));
    }, 3000);

    const t0 = Date.now();
    const results = await Promise.allSettled(Array.from({ length: 30 }, () => book(A, start, 30)));
    clearTimeout(watchdog);

    const codes: Record<string, number> = {};
    for (const r of results) {
      const k = r.status === "fulfilled" ? "ok" : (findPgError(r.reason)?.code ?? String(r.reason).slice(0, 60));
      codes[k] = (codes[k] ?? 0) + 1;
    }
    const detail = `${Date.now() - t0} ms; códigos: ${JSON.stringify(codes)}${snapshot ? "; ver [diagnóstico concorrência] no log" : ""}`;

    // Com a fila por barbeiro (ADR-038) não há impasse: tudo resolve bem antes do tempo limite.
    expect(Date.now() - t0, detail).toBeLessThan(5000);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok, detail).toHaveLength(1);
    expect(failed, detail).toHaveLength(29);
    for (const f of failed) {
      expect(mapDatabaseError(f.reason)?.code, detail).toBe(ErrorCode.SLOT_UNAVAILABLE);
      expect(mapDatabaseError(f.reason)?.statusCode).toBe(409);
    }

    const { rows } = await su.query(`select count(*)::int as n from appointments where barber_id = $1 and starts_at = $2`, [
      A.barberId,
      start,
    ]);
    expect(rows[0].n).toBe(1);
  });

  it("reservas paralelas com sobreposição parcial (horários diferentes) → só 1 sucesso", async () => {
    const base = nextSlot();
    // 14:00, 14:10, 14:20 com 30 min: todos se sobrepõem entre si.
    const starts = [0, 10, 20].map((m) => new Date(base.getTime() + m * MIN));
    const results = await Promise.allSettled(starts.flatMap((s) => [book(A, s, 30), book(A, s, 30)]));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});

describe("fila por barbeiro (ADR-038)", () => {
  it("enquanto uma reserva está em andamento, a seguinte espera na trava do barbeiro, sem gravar; depois recebe 23P01 na hora", async () => {
    const start = nextSlot();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let first!: () => void;
    const inserted = new Promise<void>((r) => (first = r));

    const a = withDbContext(db, { scope: "tenant", orgId: A.orgId }, async (tx) => {
      const row = await insertAppointment(tx, {
        organizationId: A.orgId,
        barberId: A.barberId,
        customerId: A.customerId,
        source: "manual",
        status: "confirmed",
        startsAt: start,
        endsAt: new Date(start.getTime() + 30 * MIN),
        blockedUntil: new Date(start.getTime() + 30 * MIN),
        totalPriceCents: 5000,
      });
      first();
      await gate; // segura a transação aberta
      return row;
    });
    await inserted;
    const b = book(A, start, 30);

    // B precisa estar parada na trava do barbeiro (o SELECT ... FOR NO KEY UPDATE), não no INSERT.
    let waitingQuery = "";
    for (let i = 0; i < 50 && !waitingQuery; i++) {
      const { rows } = await su.query(
        `select query from pg_stat_activity
          where usename = 'barber_app' and wait_event_type = 'Lock' and datname = current_database()`,
      );
      waitingQuery = rows[0]?.query ?? "";
      if (!waitingQuery) await new Promise((r) => setTimeout(r, 50));
    }
    expect(waitingQuery).toMatch(/from "barbers".*for no key update/i);

    release();
    await expect(a).resolves.toHaveLength(1);
    const t0 = Date.now();
    await expect(b).rejects.toSatisfy((e) => mapDatabaseError(e)?.code === ErrorCode.SLOT_UNAVAILABLE);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

describe("regras de sobreposição", () => {
  it("horário adjacente é aceito (fim exclusivo)", async () => {
    const start = nextSlot();
    await book(A, start, 30);
    await expect(book(A, new Date(start.getTime() + 30 * MIN), 30)).resolves.toHaveLength(1);
  });

  it("sobreposição parcial é rejeitada", async () => {
    const start = nextSlot();
    await book(A, start, 30);
    await expect(book(A, new Date(start.getTime() + 15 * MIN), 30)).rejects.toSatisfy(
      (e) => mapDatabaseError(e)?.code === ErrorCode.SLOT_UNAVAILABLE,
    );
  });

  it("o buffer após o atendimento também ocupa a agenda", async () => {
    const start = nextSlot();
    await book(A, start, 30, { bufferMin: 10 });
    await expect(book(A, new Date(start.getTime() + 35 * MIN), 30)).rejects.toSatisfy(
      (e) => mapDatabaseError(e)?.code === ErrorCode.SLOT_UNAVAILABLE,
    );
    await expect(book(A, new Date(start.getTime() + 40 * MIN), 30)).resolves.toHaveLength(1);
  });

  it("outro barbeiro no mesmo horário é aceito", async () => {
    const start = nextSlot();
    const otherBarber = randomUUID();
    await su.query(`insert into barbers (id, organization_id, display_name) values ($1, $2, 'Outro')`, [otherBarber, A.orgId]);
    await book(A, start, 30);
    await expect(book(A, start, 30, { barberId: otherBarber })).resolves.toHaveLength(1);
  });

  it("barbeiro de outra barbearia → 404 antes de gravar (RLS na trava)", async () => {
    const B = await seedOrg(su);
    await expect(book(A, nextSlot(), 30, { barberId: B.barberId })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("cancelamento libera o horário imediatamente", async () => {
    const start = nextSlot();
    const [first] = await book(A, start, 30);
    await withDbContext(db, { scope: "tenant", orgId: A.orgId }, (tx) =>
      tx.execute(`update appointments set status = 'cancelled' where id = '${first!.id}'`),
    );
    await expect(book(A, start, 30)).resolves.toHaveLength(1);
  });
});
