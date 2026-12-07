/**
 * Push no celular (ADR-052): registro do aparelho (troca de conta, só o próprio), avisos ao
 * cliente e à barbearia pelo outbox, envio pelo worker (token morto apagado, falhas) e o
 * cliente HTTP do serviço da Expo.
 */
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { pino } from "pino";
import type { Job } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ExpoPushSender } from "../src/infra/push/expo.js";
import { PermanentPushError, type PushMessage, type PushTicket } from "../src/infra/push/types.js";
import { makePushHandler, type PushJobData } from "../src/modules/notifications/push-job.js";
import { addDays, localDate, zonedToInstant } from "../src/modules/scheduling/time.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { testUrls } from "./env.js";
import { appPool, asApp, superuserPool } from "./helpers.js";

type User = { cookie: string; userId: string; email: string };
const SP = "America/Sao_Paulo";
let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let worker: pg.Pool;
let owner: User;
let barberUser: User;
let orgId: string;
let slug: string;
let corte: string;
let joao: string;
let seq = 0;
const tok = (s: string) => `ExponentPushToken[${s.padEnd(16, "x")}]`;
const register = (u: User, token: string, appName = "cliente", platform = "android") =>
  app.inject({ method: "POST", url: "/v1/me/push-tokens", headers: { cookie: u.cookie }, remoteAddress: `10.5.0.${seq++ % 250}`, payload: { token, app: appName, platform } });
const owners = async (token: string) => (await su.query(`select user_id, app from push_tokens where token = $1`, [token])).rows;
const pushes = async (orgIdFilter: string) =>
  (await su.query(`select payload from outbox_events where event_type = 'push.send' and organization_id = $1 order by id`, [orgIdFilter])).rows.map((r) => r.payload);
const DAY = addDays(localDate(Date.now(), SP), 3);
const at = (hhmm: string) => new Date(zonedToInstant(DAY, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), SP)).toISOString();

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  worker = new pg.Pool({ connectionString: testUrls.worker, max: 3 });
  owner = await signUp(app);
  ({ id: orgId, slug } = await createOrg(app, owner.cookie));
  const staff = (method: "POST" | "PUT", path: string, payload: object) => app.inject({ method, url: `/v1/orgs/${orgId}${path}`, headers: { cookie: owner.cookie }, payload });
  corte = (await staff("POST", "/services", { name: "Corte", durationMinutes: 30, priceCents: 4500 })).json().id;
  joao = (await staff("POST", "/barbers", { displayName: "João", serviceIds: [corte] })).json().id;
  barberUser = await signUp(app);
  await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'barber')`, [orgId, barberUser.userId]);
  await su.query(`update barbers set user_id = $2 where id = $1`, [joao, barberUser.userId]);
  await staff("PUT", "/business-hours", { ranges: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "08:00", end: "20:00" })) });
  await su.query(`update organizations set is_published = true where id = $1`, [orgId]);
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await worker.end();
  await su.end();
});

describe("aparelhos", () => {
  it("registra, atualiza e troca de conta quando outro login usa o mesmo aparelho", async () => {
    const a = await signUp(app);
    const b = await signUp(app);
    const t = tok(`troca${Date.now()}`);
    expect((await register(a, t)).statusCode).toBe(204);
    expect(await owners(t)).toEqual([{ user_id: a.userId, app: "cliente" }]);
    expect((await register(a, t)).statusCode).toBe(204); // de novo: sem erro
    expect((await register(b, t, "gestao")).statusCode).toBe(204);
    expect(await owners(t)).toEqual([{ user_id: b.userId, app: "gestao" }]);
  });

  it("token inválido → 400; sem login → 401", async () => {
    const a = await signUp(app);
    expect((await register(a, "qualquer-coisa")).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/v1/me/push-tokens", payload: { token: tok("semlogin1"), app: "cliente", platform: "ios" } })).statusCode).toBe(401);
  });

  it("só apaga o próprio aparelho; RLS: cada um só vê os seus", async () => {
    const a = await signUp(app);
    const b = await signUp(app);
    const t = tok(`apagar${Date.now()}`);
    await register(a, t);
    const del = (u: User) => app.inject({ method: "DELETE", url: "/v1/me/push-tokens", headers: { cookie: u.cookie }, payload: { token: t } });
    expect((await del(b)).statusCode).toBe(204);
    expect(await owners(t)).toHaveLength(1); // b não apaga o de a
    const api = appPool(2);
    try {
      const seenByB = await asApp(api, { scope: "self", userId: b.userId }, (c) => c.query(`select token from push_tokens where token = $1`, [t]));
      expect(seenByB.rows).toHaveLength(0);
      const seenNoCtx = await asApp(api, null, (c) => c.query(`select token from push_tokens`));
      expect(seenNoCtx.rows).toHaveLength(0);
      await expect(asApp(api, { scope: "self", userId: b.userId }, (c) => c.query(`insert into push_tokens (token, user_id, app, platform) values ($1, $2, 'cliente', 'ios')`, [tok(`direto${Date.now()}`), b.userId]))).rejects.toThrow(/permission denied/);
    } finally {
      await api.end();
    }
    expect((await del(a)).statusCode).toBe(204);
    expect(await owners(t)).toHaveLength(0);
  });

  it("excluir a conta apaga os aparelhos dela", async () => {
    const a = await signUp(app);
    const t = tok(`excluir${Date.now()}`);
    await register(a, t);
    const res = await app.inject({ method: "DELETE", url: "/v1/me", headers: { cookie: a.cookie } });
    expect(res.statusCode, res.body).toBe(204);
    expect(await owners(t)).toHaveLength(0);
  });
});

describe("avisos (outbox)", () => {
  let client: User;
  const book = (startsAt: string) =>
    app.inject({
      method: "POST",
      url: `/v1/public/orgs/${slug}/appointments`,
      remoteAddress: `10.6.0.${seq++ % 250}`,
      headers: { cookie: client.cookie, "idempotency-key": `push-teste-${Date.now()}-${seq}` },
      payload: { serviceIds: [corte], barberId: joao, startsAt },
    });

  beforeAll(async () => {
    client = await signUp(app);
    await su.query(`update users set email_verified = true where id = $1`, [client.userId]);
  });

  it("agendamento confirmado: cliente recebe 'Horário confirmado'; dono e o profissional recebem 'Novo agendamento'", async () => {
    const before = (await pushes(orgId)).length;
    const res = await book(at("10:00"));
    expect(res.statusCode, res.body).toBe(201);
    const p = (await pushes(orgId)).slice(before);
    const toClient = p.find((x) => x.app === "cliente");
    const toStaff = p.find((x) => x.app === "gestao");
    expect(toClient).toMatchObject({ userIds: [client.userId], title: "Horário confirmado", url: "/horarios" });
    expect(toStaff.title).toBe("Novo agendamento");
    expect(toStaff.userIds.sort()).toEqual([owner.userId, barberUser.userId].sort());
    expect(toStaff.url).toBe(`/barbearia/${orgId}/agenda?data=${DAY}`);
    expect(toStaff.body).toContain("com João");
  });

  it("confirmação manual: barbearia recebe 'Novo pedido de horário'; cliente cancela → 'Cancelamento' para a equipe", async () => {
    await su.query(`update organizations set auto_confirm_appointments = false where id = $1`, [orgId]);
    const before = (await pushes(orgId)).length;
    const res = await book(at("14:00"));
    expect(res.statusCode, res.body).toBe(201);
    let p = (await pushes(orgId)).slice(before);
    expect(p.map((x) => `${x.app}:${x.title}`)).toEqual(["gestao:Novo pedido de horário"]); // sem push de 'recebido' ao cliente
    const cancel = await app.inject({ method: "POST", url: `/v1/me/appointments/${res.json().id}/cancel`, headers: { cookie: client.cookie } });
    expect(cancel.statusCode, cancel.body).toBeLessThan(300);
    p = (await pushes(orgId)).slice(before + 1);
    expect(p.map((x) => `${x.app}:${x.title}`)).toEqual(["gestao:Cancelamento"]);
    expect(p[0].userIds).not.toContain(client.userId);
    await su.query(`update organizations set auto_confirm_appointments = true where id = $1`, [orgId]);
  });

  it("barbearia cancela: cliente recebe 'Horário cancelado' com o motivo; quem cancelou não recebe nada", async () => {
    const res = await book(at("16:00"));
    const before = (await pushes(orgId)).length;
    const st = await app.inject({ method: "POST", url: `/v1/orgs/${orgId}/appointments/${res.json().id}/status`, headers: { cookie: owner.cookie }, payload: { status: "cancelled", reason: "Imprevisto" } });
    expect(st.statusCode, st.body).toBe(204);
    const p = (await pushes(orgId)).slice(before);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ app: "cliente", userIds: [client.userId], title: "Horário cancelado", url: `/b/${slug}` });
    expect(p[0].body).toContain("Motivo: Imprevisto");
  });
});

describe("envio pelo worker", () => {
  const log = pino({ level: "silent" });
  const job = (data: Omit<PushJobData, "eventId">) => ({ id: `j${seq++}`, data: { eventId: "1", ...data } }) as unknown as Job<PushJobData>;
  class FakeSender {
    sent: PushMessage[] = [];
    constructor(private readonly answer: (m: PushMessage) => PushTicket | Error) {}
    async send(messages: PushMessage[]) {
      this.sent.push(...messages);
      const out = messages.map(this.answer);
      const err = out.find((x) => x instanceof Error);
      if (err) throw err;
      return out as PushTicket[];
    }
  }

  it("manda para os aparelhos do app certo e apaga o de quem desinstalou", async () => {
    const u = await signUp(app);
    const vivo = tok(`vivo${Date.now()}`);
    const morto = tok(`morto${Date.now()}`);
    const outroApp = tok(`gestao${Date.now()}`);
    await register(u, vivo, "cliente", "ios");
    await register(u, morto, "cliente", "android");
    await register(u, outroApp, "gestao", "android");
    const sender = new FakeSender((m) => (m.to === morto ? { status: "error", message: "gone", details: { error: "DeviceNotRegistered" } } : { status: "ok", id: "t1" }));
    await makePushHandler({ sender, pool: worker, log })([job({ userIds: [u.userId], app: "cliente", title: "Oi", body: "Teste", url: "/horarios" })]);
    expect(sender.sent.map((m) => m.to).sort()).toEqual([morto, vivo].sort());
    expect(sender.sent[0]).toMatchObject({ title: "Oi", body: "Teste", data: { url: "/horarios" }, sound: "default" });
    expect(await owners(morto)).toHaveLength(0);
    expect(await owners(vivo)).toHaveLength(1);
  });

  it("falha permanente é descartada; temporária repete (lança); sem aparelho não chama o serviço", async () => {
    const u = await signUp(app);
    await register(u, tok(`falha${Date.now()}`));
    const permanent = new FakeSender(() => new PermanentPushError("400"));
    await expect(makePushHandler({ sender: permanent, pool: worker, log })([job({ userIds: [u.userId], app: "cliente", title: "a", body: "b" })])).resolves.toBeUndefined();
    const temporary = new FakeSender(() => new Error("503"));
    await expect(makePushHandler({ sender: temporary, pool: worker, log })([job({ userIds: [u.userId], app: "cliente", title: "a", body: "b" })])).rejects.toThrow("503");
    const none = new FakeSender(() => ({ status: "ok", id: "x" }));
    const nobody = await signUp(app);
    await makePushHandler({ sender: none, pool: worker, log })([job({ userIds: [nobody.userId], app: "cliente", title: "a", body: "b" })]);
    expect(none.sent).toHaveLength(0);
  });
});

describe("serviço da Expo (HTTP)", () => {
  it("divide em lotes de 100, manda o token de acesso e classifica erros", async () => {
    const calls: { body: unknown[]; auth?: string }[] = [];
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as unknown[];
      calls.push({ body, auth: (init.headers as Record<string, string>).authorization });
      return new Response(JSON.stringify({ data: body.map(() => ({ status: "ok", id: "t" })) }), { status: 200 });
    }) as typeof fetch;
    const msgs = Array.from({ length: 250 }, (_, i) => ({ to: tok(`lote${i}`), title: "t", body: "b" }));
    const tickets = await new ExpoPushSender("segredo", fakeFetch).send(msgs);
    expect(calls.map((c) => c.body.length)).toEqual([100, 100, 50]);
    expect(calls[0]!.auth).toBe("Bearer segredo");
    expect(tickets).toHaveLength(250);
    const status = (s: number) => (async () => new Response("x", { status: s })) as unknown as typeof fetch;
    await expect(new ExpoPushSender(undefined, status(400)).send(msgs.slice(0, 1))).rejects.toBeInstanceOf(PermanentPushError);
    await expect(new ExpoPushSender(undefined, status(429)).send(msgs.slice(0, 1))).rejects.not.toBeInstanceOf(PermanentPushError);
    await expect(new ExpoPushSender(undefined, status(503)).send(msgs.slice(0, 1))).rejects.toThrow("503");
  });
});
