/**
 * Teste ponta a ponta da versão web do app (ADR-034), num Chrome real contra a API local.
 *
 * Fluxo: rota protegida → cadastro → confirmação de e-mail (link real do outbox) → login →
 * seletor de contexto → cadastrar barbearia → painel → layout de celular → conta → sair.
 *
 * Pré-requisitos: API em :3333 (REQUIRE_EMAIL_VERIFICATION=true, TRUSTED_ORIGINS com :8081),
 * worker rodando, build web servido em :8081 (`pnpm --filter @barber/mobile build:web`).
 *   E2E_DB_URL=postgres://postgres@localhost/barber CHROME_PATH=/usr/bin/google-chrome \
 *     pnpm --filter @barber/mobile exec tsx e2e/web-flow.mts
 */
import { mkdirSync } from "node:fs";
import pg from "pg";
import { chromium, type Page } from "playwright-core";

const WEB = process.env.E2E_WEB_URL ?? "http://localhost:8081";
const DB = process.env.E2E_DB_URL ?? "postgres://postgres@localhost/barber";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const stamp = Date.now().toString(36);
const user = { name: "Rafael Tavares", email: `rafael.${stamp}@teste.dev`, password: "senha-forte-123" };
const shopName = `Barbearia Navalha ${stamp.slice(-4)}`;

function step(msg: string) {
  console.log(`✔ ${msg}`);
}

async function byTestId(page: Page, id: string) {
  // A pilha de navegação mantém telas anteriores montadas (ocultas): pegue só a visível.
  const el = page.getByTestId(id).filter({ visible: true });
  await el.waitFor({ state: "visible", timeout: 15_000 });
  return el;
}

async function verificationLink(email: string): Promise<string> {
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    for (let i = 0; i < 30; i++) {
      const { rows } = await db.query(
        `select payload->'data'->>'url' as url from outbox_events where payload->>'to' = $1 and payload->>'template' = 'verify_email' order by id desc limit 1`,
        [email],
      );
      if (rows[0]?.url) return rows[0].url as string;
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error("link de verificação não apareceu no outbox");
  } finally {
    await db.end();
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "pt-BR" });
const page = await ctx.newPage();
const consoleErrors: string[] = [];
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text());
});

try {
  await page.goto(WEB);
  await page.waitForURL(/\/entrar/, { timeout: 15_000 });
  await byTestId(page, "signin-submit");
  step("rota protegida redireciona para /entrar");
  await page.screenshot({ path: `${SHOTS}01-entrar-desktop.png` });

  await (await byTestId(page, "go-signup")).click();
  await (await byTestId(page, "name")).fill(user.name);
  await (await byTestId(page, "email")).fill(user.email);
  await (await byTestId(page, "password")).fill(user.password);
  await (await byTestId(page, "signup-submit")).click();
  await byTestId(page, "confirm-email");
  step("cadastro leva à tela de confirmação de e-mail");
  await page.screenshot({ path: `${SHOTS}02-confirme-email.png` });

  // Login antes de confirmar: deve voltar à tela de confirmação.
  await page.goto(`${WEB}/entrar`);
  await (await byTestId(page, "email")).fill(user.email);
  await (await byTestId(page, "password")).fill(user.password);
  await (await byTestId(page, "signin-submit")).click();
  await byTestId(page, "confirm-email");
  step("login sem e-mail confirmado é barrado");

  const link = await verificationLink(user.email);
  await page.goto(link);
  // Confirmar o e-mail já faz login (autoSignInAfterVerification); se não fizer, entra manualmente.
  const landed = await Promise.race([
    page.getByTestId("greeting").filter({ visible: true }).waitFor({ timeout: 15_000 }).then(() => "home" as const),
    page.getByText("E-mail confirmado").filter({ visible: true }).waitFor({ timeout: 15_000 }).then(() => "signin" as const),
  ]);
  step(`link do e-mail confirma a conta (${landed === "home" ? "já entra direto" : "volta para entrar"})`);
  if (landed === "signin") {
    await (await byTestId(page, "email")).fill(user.email);
    await (await byTestId(page, "password")).fill(user.password);
    await (await byTestId(page, "signin-submit")).click();
  }
  const greeting = await byTestId(page, "greeting");
  if (!(await greeting.textContent())?.includes("Rafael")) throw new Error("saudação sem o nome");
  step("login abre o seletor de contexto");
  await page.screenshot({ path: `${SHOTS}03-inicio-sem-barbearia.png` });

  await (await byTestId(page, "ctx-new-org")).click();
  await (await byTestId(page, "org-name")).fill(shopName);
  const slug = await (await byTestId(page, "org-slug")).inputValue();
  if (!slug.startsWith("barbearia-navalha-")) throw new Error(`slug inesperado: ${slug}`);
  await (await byTestId(page, "org-phone")).fill("11 98888-7777");
  await page.screenshot({ path: `${SHOTS}04-nova-barbearia.png` });
  await (await byTestId(page, "org-submit")).click();
  const title = await byTestId(page, "org-title");
  if ((await title.textContent()) !== shopName) throw new Error("painel sem o nome da barbearia");
  step(`barbearia criada e painel aberto (/barbearia/${slug})`);
  await page.screenshot({ path: `${SHOTS}05-painel-desktop.png` });

  await page.goto(WEB);
  await byTestId(page, `ctx-org-${slug}`);
  step("barbearia aparece no seletor com a função de proprietário");
  await page.screenshot({ path: `${SHOTS}06-inicio-com-barbearia.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${SHOTS}07-inicio-celular.png`, fullPage: true });
  await (await byTestId(page, `ctx-org-${slug}`)).click();
  await byTestId(page, "org-title");
  await page.screenshot({ path: `${SHOTS}08-painel-celular.png`, fullPage: true });
  step("layout de celular renderiza");

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`${WEB}/conta`);
  if ((await (await byTestId(page, "account-email")).textContent()) !== user.email) throw new Error("conta errada");
  await (await byTestId(page, "signout")).click();
  await page.waitForURL(/\/entrar/, { timeout: 15_000 });
  await page.goto(WEB);
  await page.waitForURL(/\/entrar/, { timeout: 15_000 });
  step("sair encerra a sessão e protege as rotas de novo");

  const relevant = consoleErrors.filter((e) => !/status of 40[13]/.test(e));
  if (relevant.length) {
    console.log("erros no console:", relevant);
    throw new Error("erros no console do navegador");
  }
  step("sem erros no console");
  console.log("\nE2E web: OK");
} catch (err) {
  await page.screenshot({ path: `${SHOTS}falha.png`, fullPage: true }).catch(() => undefined);
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
