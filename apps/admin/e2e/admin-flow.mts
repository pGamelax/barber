/**
 * Teste ponta a ponta do painel admin (Chrome real, API real).
 *
 * Fluxo: usuário comum não acessa → bootstrap via `admin:grant` (CLI real) → login →
 * 2FA obrigatório: ativação com QR/chave e código TOTP calculado aqui → lista de barbearias →
 * sair → novo login pede o código → lista de novo.
 *
 * Pré-requisitos: API em :3333 (TRUSTED_ORIGINS com http://localhost:3000), build do admin
 * servido em :3000 (`node scripts/serve-static.mjs apps/admin/out 3000`).
 *   E2E_DB_URL=postgres://postgres:postgres@localhost:5432/barber \
 *   MIGRATOR_DATABASE_URL=postgres://barber_migrator:migrator@localhost:5432/barber \
 *     pnpm --filter @barber/admin exec tsx e2e/admin-flow.mts
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { chromium, type Page } from "playwright-core";
import { totp } from "./totp.mjs";

const WEB = process.env.E2E_ADMIN_URL ?? "http://localhost:3000";
const API = process.env.E2E_API_URL ?? "http://localhost:3333";
const DB = process.env.E2E_DB_URL ?? "postgres://postgres:postgres@localhost:5432/barber";
const MIGRATOR = process.env.MIGRATOR_DATABASE_URL ?? "postgres://barber_migrator:migrator@localhost:5432/barber";
const SHOTS = fileURLToPath(new URL("./screenshots/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });

const stamp = Date.now().toString(36);
const password = "senha-forte-admin-123";
const step = (m: string) => console.log(`✔ ${m}`);

/** Cria conta pela API e confirma o e-mail no banco (atalho só de teste). */
async function createUser(email: string): Promise<string> {
  const res = await fetch(`${API}/v1/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB },
    body: JSON.stringify({ name: "Equipe Plataforma", email, password }),
  });
  if (!res.ok) throw new Error(`cadastro falhou: ${res.status} ${await res.text()}`);
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const { rows } = await db.query(`update users set email_verified = true where email = $1 returning id`, [email]);
  await db.end();
  return rows[0].id as string;
}

async function el(page: Page, id: string) {
  const l = page.getByTestId(id);
  await l.waitFor({ state: "visible", timeout: 15_000 });
  return l;
}

async function signIn(page: Page, email: string) {
  await page.goto(`${WEB}/entrar/`);
  await (await el(page, "email")).fill(email);
  await (await el(page, "password")).fill(password);
  await (await el(page, "signin")).click();
}

/** Código TOTP; se estiver no fim da janela de 30 s, espera a próxima para não expirar no meio. */
async function freshCode(secret: string): Promise<string> {
  const remaining = 30 - (Math.floor(Date.now() / 1000) % 30);
  if (remaining < 5) await new Promise((r) => setTimeout(r, remaining * 1000 + 200));
  return totp(secret);
}

const adminEmail = `admin.${stamp}@teste.dev`;
const plainEmail = `comum.${stamp}@teste.dev`;
await createUser(plainEmail);
const adminId = await createUser(adminEmail);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", headless: true });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "pt-BR" })).newPage();
const consoleErrors: string[] = [];
page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

try {
  await page.goto(WEB);
  await page.waitForURL(/\/entrar\/$/);
  step("sem sessão, o painel manda para /entrar");

  await signIn(page, plainEmail);
  await page.getByText("não tem acesso à administração").waitFor({ timeout: 15_000 });
  step("usuário comum não vê nada (a API responde 404)");
  await (await el(page, "signout")).click();
  await page.waitForURL(/\/entrar\/$/);

  // Bootstrap pelo comando real, como no README.
  const out = execFileSync(process.execPath, ["--import", "tsx", "src/cli/grant-admin.ts", adminEmail], {
    cwd: fileURLToPath(new URL("../../api/", import.meta.url)),
    env: { ...process.env, MIGRATOR_DATABASE_URL: MIGRATOR },
    encoding: "utf8",
  });
  if (!out.includes("SUPER_ADMIN concedido")) throw new Error(`admin:grant: ${out}`);
  step("admin:grant concede SUPER_ADMIN pela linha de comando");

  await signIn(page, adminEmail);
  await page.waitForURL(/\/ativar-2fa\/$/, { timeout: 15_000 });
  step("admin sem 2FA é obrigado a ativar");
  await (await el(page, "password")).fill(password);
  await (await el(page, "start-2fa")).click();
  const secret = (await (await el(page, "totp-secret")).textContent())!.trim();
  await page.screenshot({ path: `${SHOTS}01-ativar-2fa.png`, fullPage: true });
  await (await el(page, "code")).fill(await freshCode(secret));
  await (await el(page, "confirm-2fa")).click();
  await el(page, "orgs").catch(async () => {
    await page.getByText("Nenhuma barbearia").waitFor({ timeout: 15_000 });
  });
  step("2FA ativado com código do app autenticador; lista de barbearias aberta");
  await page.screenshot({ path: `${SHOTS}02-barbearias.png`, fullPage: true });

  await (await el(page, "signout")).click();
  await page.waitForURL(/\/entrar\/$/);
  await signIn(page, adminEmail);
  await page.waitForURL(/\/codigo\/$/, { timeout: 15_000 });
  step("novo login pede o código de 2FA");
  await (await el(page, "code")).fill("000000");
  await (await el(page, "verify")).click();
  await page.getByRole("alert").waitFor({ timeout: 15_000 });
  step("código errado é recusado");
  // Espera a próxima janela para não reutilizar o código da ativação.
  await new Promise((r) => setTimeout(r, (30 - (Math.floor(Date.now() / 1000) % 30)) * 1000 + 300));
  await (await el(page, "code")).fill(await freshCode(secret));
  await (await el(page, "verify")).click();
  await page.waitForURL(new RegExp(`^${WEB}/?$`), { timeout: 15_000 });
  await (await el(page, "signout")).waitFor();
  step("código correto entra no painel");

  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const audit = await db.query(`select 1 from audit_logs where action = 'platform_admin.grant' and entity_id = $1`, [adminId]);
  await db.end();
  if (!audit.rowCount) throw new Error("concessão de admin sem auditoria");
  step("concessão auditada");

  const relevant = consoleErrors.filter((e) => !/status of 40[134]/.test(e));
  if (relevant.length) throw new Error(`erros no console: ${relevant.join(" | ")}`);
  console.log("\nE2E admin: OK");
} catch (err) {
  await page.screenshot({ path: `${SHOTS}falha.png`, fullPage: true }).catch(() => undefined);
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
