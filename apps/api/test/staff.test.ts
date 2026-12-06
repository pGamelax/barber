/**
 * Fase 2, entrega 3: equipe. Aceite: permissões por função e pela opção
 * "gerentes cuidam da equipe", profissional sem app, serviços por profissional,
 * convites (validade de 7 dias, uso único, e-mail certo), isolamento e auditoria.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

type User = { cookie: string; userId: string; email: string };
let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: User;
let orgId: string;
let corte: string;
let barba: string;

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  orgId = (await createOrg(app, owner.cookie)).id;
  const mk = async (name: string) =>
    (await app.inject({ method: "POST", url: `/v1/orgs/${orgId}/services`, headers: { cookie: owner.cookie }, payload: { name, durationMinutes: 30, priceCents: 4000 } })).json().id as string;
  corte = await mk("Corte");
  barba = await mk("Barba");
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

const url = (path: string, id = orgId) => `/v1/orgs/${id}${path}`;
const call = (method: "GET" | "POST" | "PATCH" | "PUT", path: string, cookie: string, payload?: object) =>
  app.inject({ method, url: path, headers: { cookie }, ...(payload ? { payload } : {}) });
const team = async (cookie: string, id = orgId) => {
  const res = await call("GET", url("/team", id), cookie);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

async function member(role: "manager" | "barber", id = orgId): Promise<User & { memberId: string }> {
  const u = await signUp(app);
  const { rows } = await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, $3) returning id`, [id, u.userId, role]);
  return { ...u, memberId: rows[0].id };
}
const setManagersCanManageStaff = (on: boolean) => su.query(`update organizations set managers_can_manage_staff = $2 where id = $1`, [orgId, on]);
const verify = (userId: string) => su.query(`update users set email_verified = true where id = $1`, [userId]);

/** Cria convite pela API e devolve o token lido do e-mail no outbox. */
async function invite(cookie: string, payload: { name: string; email: string; role: "manager" | "barber"; barberId?: string }) {
  const res = await call("POST", url("/invitations"), cookie, payload);
  expect(res.statusCode, res.body).toBe(201);
  const { rows } = await su.query(
    `select payload from outbox_events where payload->>'template' = 'team_invite' and payload->>'to' = $1 order by id desc limit 1`,
    [payload.email.toLowerCase()],
  );
  const link = new URL(rows[0].payload.data.url);
  return { id: res.json().id as string, token: link.searchParams.get("token")!, link };
}

describe("profissionais", () => {
  it("dono cadastra profissional sem app com serviços; aparece na equipe", async () => {
    const res = await call("POST", url("/barbers"), owner.cookie, { displayName: "João Navalha", serviceIds: [corte, barba] });
    expect(res.statusCode, res.body).toBe(201);
    const t = await team(owner.cookie);
    const joao = t.barbers.find((b: { id: string }) => b.id === res.json().id);
    expect(joao).toMatchObject({ displayName: "João Navalha", hasAccount: false, isActive: true });
    expect(joao.serviceIds.sort()).toEqual([corte, barba].sort());
    expect(t).toMatchObject({ canManageBarbers: true, canManageManagers: true });
  });

  it("dono se cadastra como profissional ('eu também atendo') só uma vez", async () => {
    const res = await call("POST", url("/barbers"), owner.cookie, { displayName: "Dono", linkSelf: true });
    expect(res.statusCode, res.body).toBe(201);
    expect((await call("POST", url("/barbers"), owner.cookie, { displayName: "Dono 2", linkSelf: true })).statusCode).toBe(409);
    const me = (await team(owner.cookie)).members.find((m: { isMe: boolean }) => m.isMe);
    expect(me.barberId).toBe(res.json().id);
  });

  it("troca os serviços (substitui o conjunto) e recusa serviço de outra barbearia", async () => {
    const id = (await call("POST", url("/barbers"), owner.cookie, { displayName: "Pedro" })).json().id;
    expect((await call("PUT", url(`/barbers/${id}/services`), owner.cookie, { serviceIds: [barba, barba] })).statusCode).toBe(204);
    expect((await team(owner.cookie)).barbers.find((b: { id: string }) => b.id === id).serviceIds).toEqual([barba]);

    const other = await signUp(app);
    const otherOrg = (await createOrg(app, other.cookie)).id;
    const foreign = (await call("POST", url("/services", otherOrg), other.cookie, { name: "Alheio", durationMinutes: 30, priceCents: 1 })).json().id;
    const bad = await call("PUT", url(`/barbers/${id}/services`), owner.cookie, { serviceIds: [foreign] });
    expect(bad.statusCode).toBe(400);
    expect((await team(owner.cookie)).barbers.find((b: { id: string }) => b.id === id).serviceIds).toEqual([barba]);
  });

  it("edita e desativa; auditoria registra os campos", async () => {
    const id = (await call("POST", url("/barbers"), owner.cookie, { displayName: "Lucas" })).json().id;
    const res = await call("PATCH", url(`/barbers/${id}`), owner.cookie, { displayName: "Lucas Tesoura", isActive: false });
    expect(res.statusCode, res.body).toBe(204);
    expect((await team(owner.cookie)).barbers.find((b: { id: string }) => b.id === id)).toMatchObject({ displayName: "Lucas Tesoura", isActive: false });
    const { rows } = await su.query(`select metadata from audit_logs where entity_id = $1 and action = 'barber.update'`, [id]);
    expect(rows[0].metadata.changed.sort()).toEqual(["displayName", "isActive"]);
    expect((await call("PATCH", url(`/barbers/${id}`), owner.cookie, {})).statusCode).toBe(400);
  });
});

describe("permissões", () => {
  it("barbeiro não vê nem mexe na equipe", async () => {
    const b = await member("barber");
    expect((await call("GET", url("/team"), b.cookie)).statusCode).toBe(403);
    expect((await call("POST", url("/barbers"), b.cookie, { displayName: "X Y" })).statusCode).toBe(403);
    expect((await call("POST", url("/invitations"), b.cookie, { name: "X Y", email: "x@teste.dev", role: "barber" })).statusCode).toBe(403);
  });

  it("gerente sem a opção: vê a equipe, mas não altera; pode criar o próprio perfil", async () => {
    await setManagersCanManageStaff(false);
    const m = await member("manager");
    const t = await team(m.cookie);
    expect(t).toMatchObject({ canManageBarbers: false, canManageManagers: false });
    expect((await call("POST", url("/barbers"), m.cookie, { displayName: "Novo" })).statusCode).toBe(403);
    expect((await call("POST", url("/invitations"), m.cookie, { name: "Fulano", email: `f${Date.now()}@teste.dev`, role: "barber" })).statusCode).toBe(403);
    expect((await call("POST", url("/barbers"), m.cookie, { displayName: "Gerente", linkSelf: true })).statusCode).toBe(201);
  });

  it("gerente com a opção: cuida de barbeiros, nunca de gerentes nem do dono", async () => {
    await setManagersCanManageStaff(true);
    const m = await member("manager");
    const other = await member("manager");
    const b = await member("barber");
    expect((await team(m.cookie)).canManageBarbers).toBe(true);
    expect((await call("POST", url("/barbers"), m.cookie, { displayName: "Novo Barbeiro" })).statusCode).toBe(201);
    expect((await call("POST", url("/invitations"), m.cookie, { name: "Fulano", email: `g${Date.now()}@teste.dev`, role: "barber" })).statusCode).toBe(201);
    expect((await call("POST", url("/invitations"), m.cookie, { name: "Fulano", email: `h${Date.now()}@teste.dev`, role: "manager" })).statusCode).toBe(403);
    expect((await call("PATCH", url(`/members/${b.memberId}`), m.cookie, { status: "disabled" })).statusCode).toBe(204);
    expect((await call("PATCH", url(`/members/${b.memberId}`), m.cookie, { role: "manager" })).statusCode).toBe(403);
    expect((await call("PATCH", url(`/members/${other.memberId}`), m.cookie, { status: "disabled" })).statusCode).toBe(403);

    const ownerMember = (await team(owner.cookie)).members.find((x: { isMe: boolean }) => x.isMe).memberId;
    expect((await call("PATCH", url(`/members/${ownerMember}`), m.cookie, { status: "disabled" })).statusCode).toBe(403);
    // Perfil de profissional do dono também fica fora do alcance do gerente.
    const ownerBarber = (await team(owner.cookie)).members.find((x: { isMe: boolean }) => x.isMe).barberId;
    expect((await call("PATCH", url(`/barbers/${ownerBarber}`), m.cookie, { displayName: "Outro" })).statusCode).toBe(403);
    await setManagersCanManageStaff(false);
  });

  it("dono promove, rebaixa e desativa; desativar tira o perfil da agenda; não altera a si mesmo", async () => {
    const b = await member("barber");
    const bid = (await call("POST", url("/barbers"), b.cookie, { displayName: "x" })).statusCode; // barbeiro não cria
    expect(bid).toBe(403);
    const { rows } = await su.query(`insert into barbers (organization_id, user_id, display_name) values ($1, $2, 'Com conta') returning id`, [orgId, b.userId]);
    expect((await call("PATCH", url(`/members/${b.memberId}`), owner.cookie, { role: "manager" })).statusCode).toBe(204);
    expect((await call("PATCH", url(`/members/${b.memberId}`), owner.cookie, { role: "barber", status: "disabled" })).statusCode).toBe(204);
    const t = await team(owner.cookie);
    expect(t.members.find((x: { memberId: string }) => x.memberId === b.memberId)).toMatchObject({ role: "barber", status: "disabled", barberId: rows[0].id });
    expect(t.barbers.find((x: { id: string }) => x.id === rows[0].id)).toMatchObject({ isActive: false, hasAccount: true });
    // A pessoa desativada perde o acesso à barbearia.
    expect((await call("GET", url("/services"), b.cookie)).statusCode).toBe(404);

    const me = t.members.find((x: { isMe: boolean }) => x.isMe).memberId;
    expect((await call("PATCH", url(`/members/${me}`), owner.cookie, { status: "disabled" })).statusCode).toBe(403);
    expect((await call("PATCH", url(`/members/${b.memberId}`), owner.cookie, { role: "owner" })).statusCode).toBe(400);
  });
});

describe("convites", () => {
  it("convite gera e-mail com link; banco guarda só o hash; aceitar vira membro e cria o perfil", async () => {
    const guest = await signUp(app);
    const inv = await invite(owner.cookie, { name: "Carlos Barbeiro", email: guest.email.toUpperCase(), role: "barber" });
    expect(inv.link.pathname).toBe("/convite");
    expect(inv.token.length).toBeGreaterThanOrEqual(40);
    const { rows } = await su.query(`select token_hash, email from organization_invitations where id = $1`, [inv.id]);
    expect(rows[0].token_hash).not.toContain(inv.token);
    expect(rows[0].email).toBe(guest.email);
    expect((await team(owner.cookie)).invitations.find((i: { id: string }) => i.id === inv.id)).toMatchObject({ status: "pending", role: "barber" });

    const preview = await app.inject({ url: `/v1/invitations/preview?token=${inv.token}`, headers: { cookie: guest.cookie } });
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json()).toMatchObject({ organizationId: orgId, role: "barber", status: "pending", organizationName: "Barbearia Teste" });

    // E-mail ainda não confirmado → recusa.
    const early = await call("POST", "/v1/invitations/accept", guest.cookie, { token: inv.token });
    expect(early.statusCode).toBe(403);
    expect(early.json().error.code).toBe("INVITE_EMAIL_MISMATCH");

    await verify(guest.userId);
    const ok = await call("POST", "/v1/invitations/accept", guest.cookie, { token: inv.token });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().organizationId).toBe(orgId);
    const t = await team(owner.cookie);
    const m = t.members.find((x: { userId: string }) => x.userId === guest.userId);
    expect(m).toMatchObject({ role: "barber", status: "active" });
    expect(t.barbers.find((b: { id: string }) => b.id === m.barberId)).toMatchObject({ displayName: "Carlos Barbeiro", hasAccount: true });
    expect(t.invitations.some((i: { id: string }) => i.id === inv.id)).toBe(false);

    // Uso único.
    const again = await call("POST", "/v1/invitations/accept", guest.cookie, { token: inv.token });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("INVITE_USED");
  });

  it("convite ligado a profissional sem app: a conta assume aquele perfil", async () => {
    const pid = (await call("POST", url("/barbers"), owner.cookie, { displayName: "Sem App", serviceIds: [corte] })).json().id;
    const guest = await signUp(app);
    await verify(guest.userId);
    const inv = await invite(owner.cookie, { name: "Sem App", email: guest.email, role: "barber", barberId: pid });
    expect((await call("POST", "/v1/invitations/accept", guest.cookie, { token: inv.token })).statusCode).toBe(200);
    const t = await team(owner.cookie);
    expect(t.members.find((x: { userId: string }) => x.userId === guest.userId).barberId).toBe(pid);
    expect(t.barbers.find((b: { id: string }) => b.id === pid)).toMatchObject({ hasAccount: true, serviceIds: [corte] });
    // Perfil já com conta não aceita novo convite.
    const taken = await call("POST", url("/invitations"), owner.cookie, { name: "Outra", email: `o${Date.now()}@teste.dev`, role: "barber", barberId: pid });
    expect(taken.statusCode).toBe(409);
    expect(taken.json().error.code).toBe("BARBER_TAKEN");
  });

  it("outra conta não aceita convite de outro e-mail", async () => {
    const inv = await invite(owner.cookie, { name: "Alguém", email: `alguem${Date.now()}@teste.dev`, role: "manager" });
    const intruder = await signUp(app);
    await verify(intruder.userId);
    const res = await call("POST", "/v1/invitations/accept", intruder.cookie, { token: inv.token });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("INVITE_EMAIL_MISMATCH");
  });

  it("convite expirado: 410; aparece como expirado; novo convite para o mesmo e-mail cancela o antigo", async () => {
    const guest = await signUp(app);
    await verify(guest.userId);
    const inv = await invite(owner.cookie, { name: "Atrasado", email: guest.email, role: "barber" });
    // Pendente e válido bloqueia um segundo convite.
    const dup = await call("POST", url("/invitations"), owner.cookie, { name: "Atrasado", email: guest.email, role: "barber" });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("INVITE_PENDING");

    await su.query(`update organization_invitations set expires_at = now() - interval '1 minute' where id = $1`, [inv.id]);
    expect((await team(owner.cookie)).invitations.find((i: { id: string }) => i.id === inv.id).status).toBe("expired");
    const late = await call("POST", "/v1/invitations/accept", guest.cookie, { token: inv.token });
    expect(late.statusCode).toBe(410);
    expect(late.json().error.code).toBe("INVITE_EXPIRED");

    const fresh = await invite(owner.cookie, { name: "Atrasado", email: guest.email, role: "barber" });
    const { rows } = await su.query(`select revoked_at from organization_invitations where id = $1`, [inv.id]);
    expect(rows[0].revoked_at).not.toBeNull();
    expect((await call("POST", "/v1/invitations/accept", guest.cookie, { token: fresh.token })).statusCode).toBe(200);
  });

  it("validade é de 7 dias", async () => {
    const inv = await invite(owner.cookie, { name: "Sete Dias", email: `sete${Date.now()}@teste.dev`, role: "barber" });
    const { rows } = await su.query(`select extract(epoch from expires_at - created_at)::int s from organization_invitations where id = $1`, [inv.id]);
    expect(Math.abs(rows[0].s - 7 * 86400)).toBeLessThan(60);
  });

  it("revogar cancela; aceitar depois → 409; revogar duas vezes → 409", async () => {
    const guest = await signUp(app);
    await verify(guest.userId);
    const inv = await invite(owner.cookie, { name: "Revogado", email: guest.email, role: "barber" });
    expect((await call("POST", url(`/invitations/${inv.id}/revoke`), owner.cookie)).statusCode).toBe(204);
    expect((await call("POST", url(`/invitations/${inv.id}/revoke`), owner.cookie)).statusCode).toBe(409);
    expect((await call("POST", "/v1/invitations/accept", guest.cookie, { token: inv.token })).json().error.code).toBe("INVITE_USED");
  });

  it("quem já é da equipe não recebe convite; token inexistente → 404; sem sessão → 401", async () => {
    const m = await member("barber");
    const res = await call("POST", url("/invitations"), owner.cookie, { name: "Já Membro", email: m.email, role: "barber" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("ALREADY_MEMBER");
    const fake = "x".repeat(43);
    expect((await call("POST", "/v1/invitations/accept", m.cookie, { token: fake })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/invitations/preview?token=${fake}`, headers: { cookie: m.cookie } })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/v1/invitations/accept", payload: { token: fake } })).statusCode).toBe(401);
  });

  it("auditoria registra criação, revogação e aceite", async () => {
    const { rows } = await su.query(
      `select action, count(*)::int n from audit_logs where organization_id = $1 and action like 'invitation.%' group by action`,
      [orgId],
    );
    const by = Object.fromEntries(rows.map((r) => [r.action, r.n]));
    expect(by["invitation.create"]).toBeGreaterThan(0);
    expect(by["invitation.revoke"]).toBeGreaterThan(0);
    expect(by["invitation.accept"]).toBeGreaterThan(0);
  });
});

describe("isolamento entre barbearias", () => {
  it("dono de outra barbearia não vê nem altera a equipe daqui", async () => {
    const other = await signUp(app);
    const otherOrg = (await createOrg(app, other.cookie)).id;
    const t = await team(owner.cookie);
    const someBarber = t.barbers[0].id;
    const someMember = t.members.find((m: { isMe: boolean }) => !m.isMe).memberId;
    const someInvite = (await invite(owner.cookie, { name: "Isolado", email: `iso${Date.now()}@teste.dev`, role: "barber" })).id;

    expect((await call("GET", url("/team"), other.cookie)).statusCode).toBe(404);
    // Pela barbearia dele, os ids daqui não existem.
    expect((await call("PATCH", url(`/barbers/${someBarber}`, otherOrg), other.cookie, { displayName: "Hack" })).statusCode).toBe(404);
    expect((await call("PUT", url(`/barbers/${someBarber}/services`, otherOrg), other.cookie, { serviceIds: [] })).statusCode).toBe(404);
    expect((await call("PATCH", url(`/members/${someMember}`, otherOrg), other.cookie, { status: "disabled" })).statusCode).toBe(404);
    expect((await call("POST", url(`/invitations/${someInvite}/revoke`, otherOrg), other.cookie)).statusCode).toBe(404);
    const theirs = await team(other.cookie, otherOrg);
    expect(theirs.barbers).toEqual([]);
    expect(theirs.invitations).toEqual([]);
    expect(theirs.members).toHaveLength(1);
  });
});

describe("foto do profissional (ADR-046)", () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 7)]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 9)]);
  const put = (cookie: string, barberId: string, contentType: string, bytes: Buffer, org = orgId) =>
    app.inject({ method: "PUT", url: url(`/barbers/${barberId}/photo`, org), headers: { cookie }, payload: { contentType, data: bytes.toString("base64") } });
  const media = (id: string) => app.inject({ url: `/v1/media/${id}` });

  it("dono envia; a imagem sai pública, com cache longo; trocar apaga a anterior; remover volta às iniciais", async () => {
    const id = (await call("POST", url("/barbers"), owner.cookie, { displayName: "Com Foto" })).json().id;
    const res = await put(owner.cookie, id, "image/png", png);
    expect(res.statusCode, res.body).toBe(200);
    const first = res.json().photoId;
    const img = await media(first);
    expect(img.statusCode).toBe(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.headers["cache-control"]).toContain("immutable");
    expect(img.headers["x-content-type-options"]).toBe("nosniff");
    // Os apps (outro endereço) precisam conseguir exibir a imagem.
    expect(img.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    expect(img.rawPayload.equals(png)).toBe(true);
    expect((await team(owner.cookie)).barbers.find((b: { id: string }) => b.id === id).photoId).toBe(first);

    const second = (await put(owner.cookie, id, "image/jpeg", jpg)).json().photoId;
    expect(second).not.toBe(first);
    expect((await media(first)).statusCode).toBe(404);
    expect((await media(second)).headers["content-type"]).toBe("image/jpeg");

    expect((await app.inject({ method: "DELETE", url: url(`/barbers/${id}/photo`), headers: { cookie: owner.cookie } })).statusCode).toBe(204);
    expect((await team(owner.cookie)).barbers.find((b: { id: string }) => b.id === id).photoId).toBeNull();
    expect((await media(second)).statusCode).toBe(404);
    const { rows } = await su.query(`select action from audit_logs where entity_id = $1 and action like 'barber.photo%' order by created_at`, [id]);
    expect(rows.map((r) => r.action)).toEqual(["barber.photo", "barber.photo", "barber.photo_remove"]);
  });

  it("recusa conteúdo que não é a imagem declarada, texto disfarçado e arquivo grande", async () => {
    const id = (await call("POST", url("/barbers"), owner.cookie, { displayName: "Sem Foto" })).json().id;
    expect((await put(owner.cookie, id, "image/jpeg", png)).statusCode).toBe(400);
    expect((await put(owner.cookie, id, "image/png", Buffer.from("<svg onload=alert(1)>".repeat(20)))).statusCode).toBe(400);
    expect((await put(owner.cookie, id, "image/png", Buffer.concat([png, Buffer.alloc(410_000)]))).statusCode).toBe(400);
    expect((await team(owner.cookie)).barbers.find((b: { id: string }) => b.id === id).photoId).toBeNull();
  });

  it("o próprio barbeiro troca a dele, nunca a de colegas; gerente sem a opção não troca a de outros", async () => {
    await setManagersCanManageStaff(false);
    const b = await member("barber");
    const { rows } = await su.query(`insert into barbers (organization_id, user_id, display_name) values ($1, $2, 'Barbeiro Foto') returning id`, [orgId, b.userId]);
    const colleague = (await call("POST", url("/barbers"), owner.cookie, { displayName: "Colega" })).json().id;
    expect((await put(b.cookie, rows[0].id, "image/png", png)).statusCode).toBe(200);
    expect((await put(b.cookie, colleague, "image/png", png)).statusCode).toBe(403);
    const m = await member("manager");
    expect((await put(m.cookie, colleague, "image/png", png)).statusCode).toBe(403);
  });

  it("outra barbearia não troca a foto dos profissionais daqui", async () => {
    const id = (await call("POST", url("/barbers"), owner.cookie, { displayName: "Protegido" })).json().id;
    const other = await signUp(app);
    const otherOrg = (await createOrg(app, other.cookie)).id;
    expect((await put(other.cookie, id, "image/png", png, otherOrg)).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/media/00000000-0000-4000-8000-000000000000` })).statusCode).toBe(404);
  });
});
