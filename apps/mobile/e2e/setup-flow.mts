/**
 * E2E (web, celular): assistente de configuração do dono. Cadastro → criar barbearia →
 * endereço pelo CEP + localização → serviço → "eu atendo" → horários sugeridos → sai e volta
 * pelo cartão do início → publica → link e QR code.
 * Requer API (3333) e o app web servido (8081), como o web-flow.
 */
import { mkdirSync } from "node:fs";
import pg from "pg";
import { chromium, type Page } from "playwright-core";

const WEB = process.env.E2E_WEB_URL ?? "http://localhost:8081";
const API = process.env.E2E_API_URL ?? "http://localhost:3333";
const DB = process.env.E2E_DB_URL ?? "postgres://postgres@localhost/barber";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const stamp = Date.now().toString(36);
const user = {
  name: "Marcos Lima",
  email: `marcos.${stamp}@teste.dev`,
  password: "senha-forte-456",
};
const shopName = `Corte Fino ${stamp.slice(-4)}`;
const step = (msg: string) => console.log(`✔ ${msg}`);

async function byTestId(page: Page, id: string) {
  const el = page.getByTestId(id).filter({ visible: true });
  await el.waitFor({ state: "visible", timeout: 15_000 });
  return el;
}
async function emailLink(email: string): Promise<string> {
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
    throw new Error("link de confirmação não apareceu no outbox");
  } finally {
    await db.end();
  }
}
const stepIs = async (page: Page, n: number) =>
  page.waitForFunction(
    (t) =>
      document.querySelector('[data-testid="setup-step"]')?.textContent === t,
    `Passo ${n} de 5`,
    { timeout: 10_000 },
  );

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  headless: true,
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  locale: "pt-BR",
  geolocation: { latitude: -23.5614, longitude: -46.6559 },
  permissions: ["geolocation"],
});
const page = await ctx.newPage();
const consoleErrors: string[] = [];
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text());
});
await page.route("**/v1/cep/**", (route) =>
  route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      cep: "01310-100",
      street: "Rua Augusta",
      district: "Consolação",
      city: "São Paulo",
      state: "SP",
    }),
  }),
);

try {
  await page.goto(`${WEB}/criar-conta`);
  await (await byTestId(page, "name")).fill(user.name);
  await (await byTestId(page, "email")).fill(user.email);
  await (await byTestId(page, "password")).fill(user.password);
  await (await byTestId(page, "signup-submit")).click();
  await byTestId(page, "confirm-email");
  await page.goto(await emailLink(user.email));
  const landed = await Promise.race([
    page
      .getByTestId("greeting")
      .filter({ visible: true })
      .waitFor({ timeout: 15_000 })
      .then(() => "home" as const),
    page
      .getByText("E-mail confirmado")
      .filter({ visible: true })
      .waitFor({ timeout: 15_000 })
      .then(() => "signin" as const),
  ]);
  if (landed === "signin") {
    await (await byTestId(page, "email")).fill(user.email);
    await (await byTestId(page, "password")).fill(user.password);
    await (await byTestId(page, "signin-submit")).click();
  }
  await (await byTestId(page, "ctx-new-org")).click();
  await (await byTestId(page, "org-name")).fill(shopName);
  const slug = await (await byTestId(page, "org-slug")).inputValue();
  await (await byTestId(page, "org-submit")).click();
  await stepIs(page, 1);
  step("conta criada e barbearia cadastrada: o assistente abre no passo 1");

  // 1. Endereço
  await (await byTestId(page, "setup-next")).click();
  await page
    .getByText("Informe a rua.")
    .filter({ visible: true })
    .waitFor({ timeout: 5_000 });
  await (await byTestId(page, "w-cep")).fill("01310100");
  await page
    .getByText("Endereço preenchido")
    .filter({ visible: true })
    .waitFor({ timeout: 10_000 });
  if ((await (await byTestId(page, "w-street")).inputValue()) !== "Rua Augusta")
    throw new Error("CEP não preencheu a rua");
  if (await page.getByText("Informe a rua.").filter({ visible: true }).count())
    throw new Error("erro de rua continua depois do CEP");
  await (await byTestId(page, "w-number")).fill("1500");
  await (await byTestId(page, "org-location-here")).click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="org-location-set"]')
        ?.textContent?.includes("-23.56140"),
    null,
    { timeout: 10_000 },
  );
  await page.screenshot({ path: `${SHOTS}s1-endereco.png`, fullPage: true });
  await (await byTestId(page, "setup-next")).click();
  await stepIs(page, 2);
  step(
    "passo 1: rua é obrigatória; CEP preenche o endereço; localização pelo GPS",
  );

  // 2. Serviços: sem nenhum, "Continuar" fica bloqueado (só "Pular por agora").
  if (!(await (await byTestId(page, "setup-next")).isDisabled()))
    throw new Error("continuar sem serviço");
  await (await byTestId(page, "s-name")).fill("Corte");
  await (await byTestId(page, "s-price")).fill("50");
  await (await byTestId(page, "s-duration-pick-30")).click();
  await (await byTestId(page, "s-submit")).click();
  await byTestId(page, "w-service-Corte");
  await page.screenshot({ path: `${SHOTS}s2-servicos.png`, fullPage: true });
  await (await byTestId(page, "setup-next")).click();
  await stepIs(page, 3);
  step("passo 2: primeiro serviço cadastrado ali mesmo");

  // 3. Quem atende
  await (await byTestId(page, "w-i-work")).click();
  await byTestId(page, `w-barber-${user.name}`);
  if (
    !(
      await (await byTestId(page, `w-barber-${user.name}`)).textContent()
    )?.includes("1 serviço")
  )
    throw new Error("dono sem o serviço");
  await (await byTestId(page, "setup-next")).click();
  await stepIs(page, 4);
  step("passo 3: 'Sim, eu atendo' cria o perfil do dono com os serviços");

  // 4. Horários (sugestão: seg–sáb 9h–19h)
  await page.screenshot({ path: `${SHOTS}s4-horarios.png`, fullPage: true });
  await (await byTestId(page, "setup-next")).click();
  await stepIs(page, 5);
  step("passo 4: horário sugerido salvo");

  // Sai antes de publicar e volta pelo cartão do início.
  await (await byTestId(page, "setup-exit")).click();
  await (await byTestId(page, "setup-next-publicar")).click();
  await stepIs(page, 5);
  step(
    "'Continuar depois' e o cartão do início traz de volta ao passo pendente",
  );

  // 5. Publicar
  await (await byTestId(page, "setup-next")).click();
  await byTestId(page, "w-published");
  await byTestId(page, "w-qr");
  const link = (
    (await (await byTestId(page, "w-link")).textContent()) ?? ""
  ).trim();
  if (!link.endsWith(`/s/${slug}`)) throw new Error(`link: ${link}`);
  const pub = await fetch(`${API}/v1/public/orgs/${slug}`);
  if (pub.status !== 200) throw new Error(`página pública: ${pub.status}`);
  await page.screenshot({ path: `${SHOTS}s5-publicada.png`, fullPage: true });
  step("passo 5: página publicada, com link e QR code");

  await (await byTestId(page, "setup-finish")).click();
  await page
    .getByTestId("setup-steps")
    .filter({ visible: true })
    .waitFor({ state: "detached", timeout: 10_000 });
  step("'Ir para a agenda' volta ao painel sem pendências");

  const relevant = consoleErrors.filter((e) => !/status of 40[01349]/.test(e));
  if (relevant.length)
    throw new Error(`erros no console:\n${relevant.join("\n")}`);
  console.log("\nE2E assistente: OK");
} catch (err) {
  await page
    .screenshot({ path: `${SHOTS}s-erro.png`, fullPage: true })
    .catch(() => undefined);
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
