import { describe, expect, it, vi } from "vitest";
import { ResendMailSender } from "../src/infra/mail/resend.js";
import { PermanentMailError } from "../src/infra/mail/types.js";
import { loadWorkerEnv } from "../src/config/worker-env.js";

const msg = { to: "a@b.dev", subject: "Oi", html: "<p>oi</p>", text: "oi" };

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
}

describe("ResendMailSender", () => {
  it("chama POST /emails com Bearer, Idempotency-Key e remetente configurado", async () => {
    const f = fakeFetch(200, { id: "re_123" });
    const sender = new ResendMailSender("re_key", "Barber <nao-responda@clashdata.pro>", f as unknown as typeof fetch);
    await expect(sender.send(msg, "outbox-7")).resolves.toEqual({ id: "re_123" });

    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer re_key");
    expect(headers["Idempotency-Key"]).toBe("outbox-7");
    expect(JSON.parse(init.body as string)).toEqual({
      from: "Barber <nao-responda@clashdata.pro>",
      to: ["a@b.dev"],
      subject: "Oi",
      html: "<p>oi</p>",
      text: "oi",
    });
  });

  it("4xx é permanente (não repete); 429 e 5xx são temporários (repete)", async () => {
    const send = (status: number) => new ResendMailSender("k", "f", fakeFetch(status, "erro") as unknown as typeof fetch).send(msg, "x");
    await expect(send(422)).rejects.toBeInstanceOf(PermanentMailError);
    await expect(send(403)).rejects.toBeInstanceOf(PermanentMailError);
    for (const s of [429, 500, 503]) {
      const err = await send(s).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(PermanentMailError);
    }
  });
});

describe("configuração do worker", () => {
  const base = { DATABASE_URL: "postgres://w@localhost/db" };
  it("produção exige RESEND_API_KEY; chave exige EMAIL_FROM", () => {
    expect(() => loadWorkerEnv({ ...base, NODE_ENV: "production" })).toThrow(/RESEND_API_KEY/);
    expect(() => loadWorkerEnv({ ...base, RESEND_API_KEY: "re_x" })).toThrow(/EMAIL_FROM/);
    expect(loadWorkerEnv({ ...base }).RESEND_API_KEY).toBeUndefined();
  });
});
