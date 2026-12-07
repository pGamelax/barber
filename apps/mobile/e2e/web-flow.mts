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

const CLIENT = process.env.E2E_CLIENT_URL ?? "http://localhost:8082";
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

/** Abre uma aba da barbearia (pílula no celular, menu lateral no computador). */
async function tab(page: Page, name: "index" | "agenda" | "clientes" | "equipe" | "financeiro" | "mais") {
  await (await byTestId(page, `tab-${name}`)).click();
}

/** Link enviado por e-mail (lido do outbox, como o worker o entregaria). */
async function emailLink(email: string, template = "verify_email"): Promise<string> {
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  try {
    for (let i = 0; i < 30; i++) {
      const { rows } = await db.query(
        `select payload->'data'->>'url' as url from outbox_events where payload->>'to' = $1 and payload->>'template' = $2 order by id desc limit 1`,
        [email, template],
      );
      if (rows[0]?.url) return rows[0].url as string;
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error(`link (${template}) não apareceu no outbox`);
  } finally {
    await db.end();
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "pt-BR" });
const page = await ctx.newPage();
const consoleErrors: string[] = [];
const watchConsole = (p: Page) =>
  p.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
watchConsole(page);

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

  const link = await emailLink(user.email);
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
  step("sem barbearia, o início convida a cadastrar uma");
  await page.screenshot({ path: `${SHOTS}03-inicio-sem-barbearia.png` });

  await (await byTestId(page, "ctx-new-org")).click();
  await (await byTestId(page, "org-name")).fill(shopName);
  const slug = await (await byTestId(page, "org-slug")).inputValue();
  if (!slug.startsWith("barbearia-navalha-")) throw new Error(`slug inesperado: ${slug}`);
  await (await byTestId(page, "org-phone")).fill("11 98888-7777");
  await page.screenshot({ path: `${SHOTS}04-nova-barbearia.png` });
  await (await byTestId(page, "org-submit")).click();
  // Logo depois de criar, o assistente de configuração (testado inteiro em setup-flow.mts).
  if ((await (await byTestId(page, "setup-step")).textContent()) !== "Passo 1 de 5") throw new Error("assistente não abriu no passo 1");
  await page.screenshot({ path: `${SHOTS}04b-assistente.png` });
  await (await byTestId(page, "setup-exit")).click();
  step("barbearia criada; abre o assistente de configuração; 'Continuar depois' leva ao painel");
  const title = await byTestId(page, "org-title");
  if ((await title.textContent()) !== shopName) throw new Error("painel sem o nome da barbearia");
  await byTestId(page, "setup-card");
  step(`barbearia criada; abre direto em "Hoje" com o passo a passo (/barbearia/${slug})`);
  await page.screenshot({ path: `${SHOTS}05-painel-desktop.png` });

  // Fase 2, entrega 1: dados e regras da barbearia (em "Mais").
  await tab(page, "mais");
  await (await byTestId(page, "go-settings")).click();
  await byTestId(page, "sec-rules");
  await (await byTestId(page, "f-phone")).fill("11 97777-6666");
  // Busca de CEP: a rota da API é respondida aqui (o CI não depende de ViaCEP/BrasilAPI;
  // a lógica dos provedores é testada na API).
  await page.route("**/v1/cep/**", (route) => {
    const cep = route.request().url().split("/").pop();
    if (cep === "99999999") {
      return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { code: "CEP_NOT_FOUND", message: "CEP não encontrado", requestId: "e2e" } }) });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ cep: "01310-100", street: "Rua Augusta", district: "Consolação", city: "São Paulo", state: "SP" }),
    });
  });
  await (await byTestId(page, "f-cep")).fill("99999-999");
  await page.getByText("CEP não encontrado").filter({ visible: true }).waitFor({ timeout: 10_000 });
  step("CEP inexistente avisa para preencher manualmente");
  await (await byTestId(page, "f-cep")).fill("01310-100");
  await page.getByText("Endereço preenchido pelo CEP").filter({ visible: true }).waitFor({ timeout: 10_000 });
  for (const [id, expected] of [["f-street", "Rua Augusta"], ["f-district", "Consolação"], ["f-city", "São Paulo"]] as const) {
    const v = await (await byTestId(page, id)).inputValue();
    if (v !== expected) throw new Error(`${id} não foi preenchido pelo CEP: "${v}"`);
  }
  if (!(await (await byTestId(page, "f-state")).textContent())?.includes("SP")) throw new Error("UF não foi preenchida pelo CEP");
  step("CEP preenche rua, bairro, cidade e UF");
  await (await byTestId(page, "sec-address")).screenshot({ path: `${SHOTS}05a-cep-preenchido.png` });
  await (await byTestId(page, "f-number")).fill("1500");
  await (await byTestId(page, "f-interval-30")).click();
  await (await byTestId(page, "f-cancel-1440")).click();
  await (await byTestId(page, "f-autoconfirm")).click();
  await page.screenshot({ path: `${SHOTS}05b-configuracoes-desktop.png`, fullPage: true });
  await (await byTestId(page, "save")).click();
  await byTestId(page, "saved");
  step("dados e regras salvos pela tela de configurações");

  await page.reload();
  await byTestId(page, "sec-rules");
  if ((await (await byTestId(page, "f-city")).inputValue()) !== "São Paulo") throw new Error("cidade não persistiu");
  if ((await (await byTestId(page, "f-phone")).inputValue()) !== "11 97777-6666") throw new Error("telefone não persistiu");
  if ((await (await byTestId(page, "f-interval-30")).getAttribute("aria-checked")) !== "true") throw new Error("intervalo não persistiu");
  step("depois de recarregar, os valores continuam lá");

  await (await byTestId(page, "f-phone")).fill("1234");
  await (await byTestId(page, "save")).click();
  await page.getByText("Use DDD + número").filter({ visible: true }).waitFor({ timeout: 10_000 });
  step("telefone inválido mostra erro no campo e não salva");
  await tab(page, "index");
  await page.waitForFunction(() => document.querySelector('[data-testid="step-dados"]')?.getAttribute("aria-label")?.endsWith("feito"), null, { timeout: 10_000 });
  await byTestId(page, "setup-next-servicos");
  step("'Hoje' marca o endereço como feito e sugere os serviços");

  // Fase 2, entrega 2: serviços (pela tela de serviços; o dono também tem o assistente).
  await tab(page, "mais");
  await (await byTestId(page, "go-services")).click();
  await byTestId(page, "services-empty");
  step("serviços: lista vazia com orientação");

  async function newService(name: string, price: string, durationChip: number, bufferChip?: number) {
    await (await byTestId(page, "new-service")).click();
    await (await byTestId(page, "s-name")).fill(name);
    await (await byTestId(page, "s-price")).fill(price);
    await (await byTestId(page, `s-duration-pick-${durationChip}`)).click();
    if (bufferChip !== undefined) await (await byTestId(page, `s-buffer-${bufferChip}`)).click();
    await (await byTestId(page, "s-submit")).click();
    await byTestId(page, `service-${name}`);
  }
  await newService("Corte", "45,00", 30);
  await newService("Barba", "30", 20, 5);
  const meta = (await (await byTestId(page, "service-meta-Barba")).textContent())?.replace(/\u00A0/g, " ");
  const price = (await (await byTestId(page, "service-price-Barba")).textContent())?.replace(/\u00A0/g, " ");
  if (meta !== "20 min+5 min de intervalo" || price !== "R$ 30,00") throw new Error(`resumo do serviço: ${meta} / ${price}`);
  step("serviços cadastrados com preço em reais, duração e intervalo");

  const order = async () =>
    page
      .locator('[data-testid^="service-"]:not([data-testid^="service-meta"]):not([data-testid^="service-price"])')
      .filter({ visible: true })
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  await (await byTestId(page, "toggle-order")).click();
  await (await byTestId(page, "up-Barba")).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="up-Barba"]')?.getAttribute("aria-disabled") === "true");
  await page.waitForTimeout(500);
  await page.reload();
  await byTestId(page, "service-Barba");
  const o = await order();
  if (o.join() !== "service-Barba,service-Corte") throw new Error(`ordem não persistiu: ${o.join()}`);
  step("ordem alterada e mantida depois de recarregar");
  await page.screenshot({ path: `${SHOTS}05c-servicos-desktop.png`, fullPage: true });

  await (await byTestId(page, "new-service")).click();
  await (await byTestId(page, "s-name")).fill("barba");
  await (await byTestId(page, "s-price")).fill("10");
  await (await byTestId(page, "s-submit")).click();
  await page.getByText("Já existe um serviço ativo com esse nome").filter({ visible: true }).waitFor({ timeout: 10_000 });
  await (await byTestId(page, "s-price")).fill("abc");
  await (await byTestId(page, "s-submit")).click();
  await page.getByText("Informe o preço").filter({ visible: true }).waitFor({ timeout: 10_000 });
  step("nome repetido e preço inválido são avisados no formulário");
  await (await byTestId(page, "back")).click();
  await (await byTestId(page, "service-Corte")).click();
  await (await byTestId(page, "s-price")).fill("50,00");
  await (await byTestId(page, "s-active")).click();
  await (await byTestId(page, "s-submit")).click();
  await byTestId(page, "show-inactive");
  if (await page.getByTestId("service-Corte").filter({ visible: true }).count()) throw new Error("serviço desativado continua visível");
  await (await byTestId(page, "show-inactive")).click();
  const cortePrice = (await (await byTestId(page, "service-price-Corte")).textContent())?.replace(/\u00A0/g, " ");
  if (cortePrice !== "R$ 50,00") throw new Error(`preço editado: ${cortePrice}`);
  step("editar preço e desativar; desativados aparecem só quando pedidos");
  // Fase 2, entrega 3: equipe (duas pessoas, dois navegadores).
  await tab(page, "equipe");
  await byTestId(page, "barbers-empty");
  await (await byTestId(page, "self-barber")).click();
  if ((await (await byTestId(page, "b-name")).inputValue()) !== user.name) throw new Error("nome do dono não veio preenchido");
  await (await byTestId(page, "b-services-Barba")).click();
  await (await byTestId(page, "b-submit")).click();
  if ((await (await byTestId(page, `barber-status-${user.name}`)).textContent()) !== "Com app") throw new Error("perfil do dono sem conta");
  if (await page.getByTestId("self-barber").filter({ visible: true }).count()) throw new Error("'Eu também atendo' continua aparecendo");
  step("dono cria o próprio perfil de profissional ('eu também atendo')");

  const pro = "Marcos Lima";
  await (await byTestId(page, "new-barber")).click();
  await (await byTestId(page, "b-name")).fill(pro);
  await (await byTestId(page, "b-services-Barba")).click();
  await (await byTestId(page, "b-submit")).click();
  if ((await (await byTestId(page, `barber-status-${pro}`)).textContent()) !== "Sem app") throw new Error("profissional sem app");
  step("profissional sem app cadastrado com seus serviços");

  // Foto do profissional: escolhe um arquivo (600×400), o app corta quadrado e reduz antes de enviar.
  await (await byTestId(page, `edit-${pro}`)).click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), (await byTestId(page, "photo-pick")).click()]);
  await chooser.setFiles(new URL("./fixtures/profissional.png", import.meta.url).pathname);
  await page.getByRole("img", { name: `Foto de ${pro}` }).filter({ visible: true }).first().waitFor({ timeout: 15_000 });
  const sent = await (async () => {
    const db = new pg.Client({ connectionString: DB });
    await db.connect();
    try {
      const { rows } = await db.query(
        `select m.content_type, octet_length(m.bytes) n from barbers b join media_files m on m.id = b.photo_media_id where b.display_name = $1 order by m.created_at desc limit 1`,
        [pro],
      );
      return rows[0] as { content_type: string; n: number } | undefined;
    } finally {
      await db.end();
    }
  })();
  if (!sent || sent.content_type !== "image/jpeg" || sent.n > 60_000) throw new Error(`foto enviada: ${JSON.stringify(sent)}`);
  await tab(page, "equipe");
  await page.getByRole("img", { name: `Foto de ${pro}` }).filter({ visible: true }).first().waitFor({ timeout: 10_000 });
  // A imagem precisa carregar de verdade (cabeçalhos de segurança podem bloqueá-la).
  await page.waitForFunction(() => [...document.querySelectorAll("img")].some((i) => i.src.includes("/v1/media/") && i.complete && i.naturalWidth > 0), null, { timeout: 10_000 });
  step(`foto do profissional: escolhida, recortada e reduzida no app (${Math.round(sent.n / 1024)} KB JPEG), aparece na equipe`);

  const guest = { name: "Marcos Lima", email: `marcos.${stamp}@teste.dev`, password: "senha-forte-456" };
  await (await byTestId(page, `invite-${pro}`)).click();
  if ((await (await byTestId(page, "i-name")).inputValue()) !== pro) throw new Error("convite sem o nome do profissional");
  await (await byTestId(page, "i-email")).fill("invalido");
  await (await byTestId(page, "i-submit")).click();
  await page.getByText("e-mail inválido").filter({ visible: true }).waitFor({ timeout: 10_000 });
  await (await byTestId(page, "i-email")).fill(guest.email);
  await (await byTestId(page, "i-submit")).click();
  await byTestId(page, "invite-sent");
  await byTestId(page, `invitation-${guest.email}`);
  step("convite enviado para o profissional sem app; aparece como pendente");
  await page.screenshot({ path: `${SHOTS}05d-equipe-desktop.png`, fullPage: true });

  // Segunda pessoa, em outro navegador, abre o link do e-mail sem estar logada.
  const inviteUrl = new URL(await emailLink(guest.email, "team_invite"));
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  const page2 = await ctx2.newPage();
  watchConsole(page2);
  await page2.goto(`${WEB}${inviteUrl.pathname}${inviteUrl.search}`);
  await (await byTestId(page2, "invite-signup")).click();
  await (await byTestId(page2, "name")).fill(guest.name);
  await (await byTestId(page2, "email")).fill(guest.email);
  await (await byTestId(page2, "password")).fill(guest.password);
  await (await byTestId(page2, "signup-submit")).click();
  await byTestId(page2, "confirm-email");
  await page2.goto(await emailLink(guest.email));
  const landed2 = await Promise.race([
    page2.getByTestId("invite-card").filter({ visible: true }).waitFor({ timeout: 15_000 }).then(() => "invite" as const),
    page2.getByText("E-mail confirmado").filter({ visible: true }).waitFor({ timeout: 15_000 }).then(() => "signin" as const),
  ]);
  if (landed2 === "signin") {
    await (await byTestId(page2, "email")).fill(guest.email);
    await (await byTestId(page2, "password")).fill(guest.password);
    await (await byTestId(page2, "signin-submit")).click();
  }
  if ((await (await byTestId(page2, "invite-org")).textContent()) !== shopName) throw new Error("convite sem o nome da barbearia");
  step("convidado cria a conta, confirma o e-mail e o convite reabre sozinho");
  await page2.screenshot({ path: `${SHOTS}11-convite-celular.png`, fullPage: true });
  await (await byTestId(page2, "invite-accept")).click();
  if ((await (await byTestId(page2, "org-title")).textContent()) !== shopName) throw new Error("aceite não abriu o painel");
  await byTestId(page2, "tab-mais");
  if (await page2.getByTestId("tab-equipe").filter({ visible: true }).count()) throw new Error("barbeiro vê a aba de equipe");
  step("convite aceito: o profissional entra na barbearia (sem a aba de equipe)");
  await page2.goto(`${WEB}${inviteUrl.pathname}${inviteUrl.search}`);
  await page2.getByText("já foi usado").filter({ visible: true }).first().waitFor({ timeout: 15_000 });
  step("link do convite não serve uma segunda vez");
  await ctx2.close();

  await page.reload();
  await (await byTestId(page, "section-profissionais")).click();
  if ((await (await byTestId(page, `barber-status-${pro}`)).textContent()) !== "Com app") throw new Error("perfil não ligado à conta");
  await (await byTestId(page, "section-convites")).click();
  if (await page.getByTestId(`invitation-${guest.email}`).filter({ visible: true }).count()) throw new Error("convite aceito ainda pendente");
  await (await byTestId(page, "section-acesso")).click();
  if ((await (await byTestId(page, `member-role-${guest.email}`)).textContent()) !== "Barbeiro") throw new Error("função do convidado");
  await (await byTestId(page, `role-${guest.email}`)).click();
  await page.waitForFunction((e) => document.querySelector(`[data-testid="member-role-${e}"]`)?.textContent === "Gerente", guest.email, { timeout: 10_000 });
  await (await byTestId(page, `role-${guest.email}`)).click();
  await page.waitForFunction((e) => document.querySelector(`[data-testid="member-role-${e}"]`)?.textContent === "Barbeiro", guest.email, { timeout: 10_000 });
  step("dono vê o perfil ligado à conta e troca a função (gerente ↔ profissional)");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${SHOTS}12-equipe-celular.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 860 });

  // Fase 2, entrega 4: horários.
  const val = async (id: string) => (await byTestId(page, id)).inputValue();
  await tab(page, "mais");
  await (await byTestId(page, "go-hours")).click();
  await byTestId(page, "hours-suggestion");
  await (await byTestId(page, "day-1-end-0")).fill("1200");
  await (await byTestId(page, "day-1-add")).click();
  await (await byTestId(page, "day-1-end-1")).fill("1900");
  await (await byTestId(page, "day-1-copy")).click();
  if ((await val("day-5-end-1")) !== "19:00" || (await val("day-5-end-0")) !== "12:00") throw new Error("copiar segunda não repetiu as faixas");
  await (await byTestId(page, "day-6-remove-1")).click();
  await (await byTestId(page, "day-6-end-0")).fill("1400");
  await (await byTestId(page, "day-2-end-0")).fill("1400");
  await (await byTestId(page, "hours-save")).click();
  await byTestId(page, "day-2-error");
  await (await byTestId(page, "day-2-end-0")).fill("1200");
  await (await byTestId(page, "hours-save")).click();
  await byTestId(page, "hours-saved");
  await page.reload();
  if ((await val("day-6-end-0")) !== "14:00" || (await val("day-1-start-1")) !== "13:00") throw new Error("horário não persistiu");
  step("funcionamento com almoço, copiar para os outros dias, sobreposição avisada, salvo e mantido");
  await page.screenshot({ path: `${SHOTS}13-horarios-desktop.png`, fullPage: true });

  await (await byTestId(page, "hours-section-profissionais")).click();
  if ((await (await byTestId(page, `barber-hours-summary-${pro}`)).textContent()) !== "Segue o horário da barbearia") throw new Error("jornada padrão");
  await (await byTestId(page, `barber-hours-${pro}`)).click();
  await (await byTestId(page, "follow-business")).click();
  await (await byTestId(page, "bday-1-toggle")).click();
  await (await byTestId(page, "bday-2-end-1")).fill("2000");
  await (await byTestId(page, "barber-hours-save")).click();
  await byTestId(page, "barber-hours-error");
  await (await byTestId(page, "bday-2-end-1")).fill("1800");
  await (await byTestId(page, "barber-hours-save")).click();
  const summary = (await (await byTestId(page, `barber-hours-summary-${pro}`)).textContent()) ?? "";
  if (summary.startsWith("Segue") || !summary.includes("Ter 09:00–12:00, 13:00–18:00") || summary.includes("Seg")) throw new Error(`jornada: ${summary}`);
  step("jornada própria do profissional (folga na segunda); fora do funcionamento é recusada");

  await (await byTestId(page, "hours-section-folgas")).click();
  await byTestId(page, "timeoff-empty");
  await (await byTestId(page, "new-timeoff")).click();
  await (await byTestId(page, "to-start-date")).fill("24122027");
  await (await byTestId(page, "to-end-date")).fill("25122027");
  await (await byTestId(page, "to-reason")).fill("Natal");
  await (await byTestId(page, "to-submit")).click();
  await byTestId(page, "timeoff-Natal");
  await (await byTestId(page, "new-timeoff")).click();
  await (await byTestId(page, "to-kind-horario")).click();
  await page.getByRole("radio", { name: new RegExp(pro) }).filter({ visible: true }).click();
  await (await byTestId(page, "to-start-date")).fill("15032027");
  await (await byTestId(page, "to-start-time")).fill("1500");
  await (await byTestId(page, "to-end-time")).fill("1400");
  await (await byTestId(page, "to-reason")).fill("Consulta");
  await (await byTestId(page, "to-submit")).click();
  await page.getByText("o fim precisa ser depois do início").filter({ visible: true }).waitFor({ timeout: 10_000 });
  await (await byTestId(page, "to-end-time")).fill("1630");
  await (await byTestId(page, "to-submit")).click();
  const consulta = await byTestId(page, "timeoff-Consulta");
  if (!(await consulta.textContent())?.includes("15/03/2027, 15:00–16:30")) throw new Error("bloqueio no horário local");
  await (await byTestId(page, "timeoff-remove-Natal")).click();
  await page.getByTestId("timeoff-Natal").waitFor({ state: "detached", timeout: 10_000 });
  step("fechamento da barbearia (Natal), bloqueio de um profissional e remoção");

  await tab(page, "index");
  await page.getByTestId("setup-steps").filter({ visible: true }).waitFor({ state: "detached", timeout: 10_000 });
  step("com dados, serviços, equipe e horários prontos, 'Hoje' tira o passo a passo");

  // Fase 3, entrega 1: agenda. Uma quarta-feira à frente (Marcos atende de terça a sábado).
  let wed = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  do {
    const t = new Date(`${wed}T12:00:00Z`);
    t.setUTCDate(t.getUTCDate() + 1);
    wed = t.toISOString().slice(0, 10);
  } while (new Date(`${wed}T12:00:00Z`).getUTCDay() !== 3);
  await tab(page, "agenda");
  if (!(await (await byTestId(page, "agenda-date")).textContent())?.startsWith("Hoje")) throw new Error("agenda não abre em hoje");
  await (await byTestId(page, "new-appointment")).click();
  await (await byTestId(page, "na-services-Barba")).click();
  await page.getByRole("radio", { name: pro }).filter({ visible: true }).click();
  await (await byTestId(page, `na-day-${wed}`)).click();
  await (await byTestId(page, "na-slot-10:00")).click();
  if (!(await (await byTestId(page, "na-summary")).textContent())?.includes("20 min")) throw new Error("resumo do serviço");
  await (await byTestId(page, "na-customer")).fill("Ana Souza");
  await (await byTestId(page, "na-new-phone")).fill("11 97777-6666");
  await (await byTestId(page, "na-submit")).click();
  await (await byTestId(page, `appt-Ana Souza-10:00`)).click();
  if ((await (await byTestId(page, "appt-status")).textContent()) !== "Confirmado") throw new Error("status do agendamento");
  if (await page.getByTestId("status-completed").filter({ visible: true }).count()) throw new Error("concluir antes da hora");
  step("agendamento manual: serviço, profissional que faz, dia, horário livre e cliente novo");
  await page.screenshot({ path: `${SHOTS}15-agendamento-desktop.png` });

  await (await byTestId(page, "status-cancelled")).click();
  await (await byTestId(page, "cancel-reason")).fill("Cliente pediu");
  await (await byTestId(page, "cancel-confirm")).click();
  await (await byTestId(page, `filter-${pro}`)).click();
  await (await byTestId(page, `free-${pro}-09:00`)).click();
  await (await byTestId(page, "na-services-Barba")).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="na-slot-09:00"]')?.getAttribute("aria-checked") === "true", null, { timeout: 10_000 });
  await (await byTestId(page, "na-customer")).fill("Ana");
  await (await byTestId(page, "na-customer-Ana Souza")).click();
  await (await byTestId(page, "na-submit")).click();
  await byTestId(page, `appt-Ana Souza-09:00`);
  if (!(await (await byTestId(page, `appt-Ana Souza-10:00`)).textContent())?.includes("Cancelado")) throw new Error("cancelado some da agenda");
  step("cancelar libera o horário; tocar num trecho livre agenda ali, com cliente que já veio");
  await page.screenshot({ path: `${SHOTS}16-agenda-desktop.png`, fullPage: true });

  // Remarcar (ADR-055): arrastar na grade uma hora para baixo e confirmar.
  const block = await byTestId(page, `appt-Ana Souza-09:00`);
  const box = (await block.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 10);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width / 2, box.y + 10 + i * 8);
  await page.mouse.up();
  if (!(await (await byTestId(page, "move-bar")).textContent())?.includes("10:00")) throw new Error("arrastar: horário de destino");
  await (await byTestId(page, "move-confirm")).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="appt-Ana Souza-10:00"]').length === 2, null, { timeout: 10_000 });
  step("remarcar arrastando na grade: confirmação com o novo horário");
  // Remarcar pelo detalhe, como encaixe depois do expediente.
  await page.getByTestId("appt-Ana Souza-10:00").filter({ hasNotText: "Cancelado" }).first().click();
  await (await byTestId(page, "appt-reschedule")).click();
  await (await byTestId(page, `rs-day-${wed}`)).click();
  await byTestId(page, "rs-slot-18:30");
  if (await page.getByTestId("rs-slot-20:00").count()) throw new Error("20:00 fora do expediente sem encaixe");
  await (await byTestId(page, "rs-fit")).click();
  await (await byTestId(page, "rs-slot-20:00")).click();
  await page.screenshot({ path: `${SHOTS}16c-remarcar-desktop.png` });
  await (await byTestId(page, "rs-confirm")).click();
  await byTestId(page, `appt-Ana Souza-20:00`);
  step("remarcar pelo detalhe: encaixe mostra horários fora do expediente");

  const agendaUrl = page.url();
  // Fase 5, entrega 1: caixa (ADR-054). Um atendimento que já começou (gravado direto no
  // banco, como se tivesse sido marcado mais cedo) é concluído e recebido no detalhe.
  const orgIdNow = new URL(page.url()).pathname.split("/")[2];
  const cashDb = new pg.Client({ connectionString: DB });
  await cashDb.connect();
  const started = await cashDb.query(
    `with b as (select id from barbers where organization_id = $1 and display_name = $2),
          c as (select id from customers where organization_id = $1 and full_name = 'Ana Souza'),
          s as (select id, name, duration_minutes, price_cents from services where organization_id = $1 and name = 'Barba'),
          a as (insert into appointments (organization_id, barber_id, customer_id, status, source, starts_at, ends_at, blocked_until, total_price_cents)
                select $1, b.id, c.id, 'confirmed', 'manual', now() - interval '15 minutes', now() + interval '5 minutes', now() + interval '5 minutes', s.price_cents from b, c, s returning id)
     insert into appointment_services (appointment_id, organization_id, service_id, position, service_name, duration_minutes, buffer_after_minutes, price_cents)
     select a.id, $1, s.id, 0, s.name, s.duration_minutes, 0, s.price_cents from a, s returning appointment_id`,
    [orgIdNow, pro],
  );
  await cashDb.end();
  const startedId = started.rows[0].appointment_id as string;
  const todaySp = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  await page.goto(`${WEB}/barbearia/${orgIdNow}/agenda/${startedId}?data=${todaySp}`);
  await (await byTestId(page, "appt-receive")).click();
  await (await byTestId(page, "pay-method-pix")).click();
  await (await byTestId(page, "pay-tip")).fill("5,00");
  await (await byTestId(page, "pay-confirm")).click();
  await byTestId(page, "appt-paid");
  step("caixa: atendimento iniciado é concluído e recebido (forma, gorjeta)");
  await tab(page, "financeiro");
  await page.waitForFunction(() => document.querySelector('[data-testid="cash-method-pix"]')?.textContent?.includes("R$"), null, { timeout: 10_000 });
  if (!(await (await byTestId(page, "cash-total")).textContent())?.startsWith("R$")) throw new Error("total do caixa");
  await byTestId(page, "cash-pay-Ana Souza");
  await (await byTestId(page, "cash-counted")).fill("0,00");
  await (await byTestId(page, "cash-close")).click();
  await byTestId(page, "cash-closed");
  step("financeiro: caixa do dia com o recebimento, por forma; fechar o caixa com o contado");
  await page.screenshot({ path: `${SHOTS}17-caixa-desktop.png`, fullPage: true });

  // Fase 3, entrega 3: o dono publica a página e pega o link (ADR-048).
  await tab(page, "mais");
  // Fase 4: assinatura (sem Asaas configurado no e2e: teste grátis e "em breve").
  await (await byTestId(page, "go-billing")).click();
  if (!(await (await byTestId(page, "billing-status")).textContent())?.includes("Teste grátis · 14 dias restantes")) throw new Error("situação da assinatura");
  await byTestId(page, "billing-soon");
  await page.goBack();
  step("assinatura: teste grátis com os dias restantes; sem Asaas configurado, 'em breve'");
  await (await byTestId(page, "go-page")).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="publication-status"]')?.textContent === "Fora do ar", null, { timeout: 10_000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="check-location"]')?.getAttribute("aria-label")?.endsWith("pendente"), null, { timeout: 5_000 });
  await (await byTestId(page, "publish")).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="publication-status"]')?.textContent === "No ar", null, { timeout: 10_000 });
  const shareLink = ((await (await byTestId(page, "share-link")).textContent()) ?? "").trim();
  if (!shareLink.endsWith(`/s/${slug}`)) throw new Error(`link: ${shareLink}`);
  await byTestId(page, "qr-code");
  await page.screenshot({ path: `${SHOTS}16b-pagina-publicada.png`, fullPage: true });
  const preview = await (await fetch(shareLink)).text();
  if (!preview.includes('property="og:title"') || !preview.includes(`/b/${slug}`)) throw new Error("prévia do link sem Open Graph ou destino");
  step("dono publica a página pelo app; o link tem prévia (Open Graph) e leva ao agendamento");
  await page.goto(agendaUrl);

  // Fase 3, entrega 2: o cliente agenda, em outro navegador (app do cliente).
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  // Na Praça da Sé (a marcação pelo botão do dono é testada mais abaixo).
  await db.query(`update organizations set latitude = -23.5505, longitude = -46.6333 where slug = $1`, [slug]);
  await db.end();
  const buyer = { name: "Joana Cliente", email: `joana.${stamp}@teste.dev`, password: "senha-forte-789" };
  // Cliente a ~4 km (Paraíso), com a localização liberada no navegador.
  const ctx3 = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "pt-BR",
    geolocation: { latitude: -23.5762, longitude: -46.6406 },
    permissions: ["geolocation"],
  });
  const page3 = await ctx3.newPage();
  watchConsole(page3);
  await page3.goto(CLIENT);
  await page3.waitForFunction(() => document.querySelector('[data-testid="place-label"]')?.textContent === "Sua localização", null, { timeout: 15_000 });
  await (await byTestId(page3, "radius-1")).click();
  await page3.waitForFunction(() => document.querySelector('[data-testid="result-count"]')?.textContent?.startsWith("Nenhuma"), null, { timeout: 10_000 });
  await (await byTestId(page3, "radius-5")).click();
  const dist = (await (await byTestId(page3, `distance-${slug}`)).textContent()) ?? "";
  if (!/^[34],\d km$/.test(dist)) throw new Error(`distância: ${dist}`);
  step(`cliente abre o app, vê a barbearia a ${dist} e o raio filtra (1 km: nenhuma; 5 km: aparece)`);
  await page3.screenshot({ path: `${SHOTS}17b-cliente-perto.png` });
  await (await byTestId(page3, `shop-${slug}`)).click();
  if ((await (await byTestId(page3, "org-name")).textContent()) !== shopName) throw new Error("página pública sem o nome");
  // Passo a passo: 1. profissional (com foto) → 2. serviço → 3. dia e horário → 4. confirmar.
  if ((await (await byTestId(page3, "step-label")).textContent()) !== "Passo 1 de 4") throw new Error("agendamento não começa pelo profissional");
  // Dentro da opção (role radio) a imagem não é exposta como "img"; procura pelo elemento.
  await page3.locator(`[data-testid="barber-${pro}"] img`).first().waitFor({ state: "attached", timeout: 10_000 });
  await page3.waitForFunction(() => [...document.querySelectorAll("img")].some((i) => i.src.includes("/v1/media/") && i.complete && i.naturalWidth > 0), null, { timeout: 10_000 });
  await page3.screenshot({ path: `${SHOTS}17c-cliente-passo1.png` });
  await (await byTestId(page3, "barber-any")).click();
  if (!(await (await byTestId(page3, "step-next")).isDisabled())) throw new Error("avançar sem serviço");
  await (await byTestId(page3, "svc-Barba")).click();
  await page3.screenshot({ path: `${SHOTS}17d-cliente-passo2.png` });
  await (await byTestId(page3, "step-next")).click();
  await (await byTestId(page3, `day-${wed}`)).click();
  await (await byTestId(page3, "slot-11:00")).click();
  await page3.screenshot({ path: `${SHOTS}18-cliente-agendar.png` });
  await (await byTestId(page3, "continue")).click();
  await (await byTestId(page3, "go-signup")).click();
  await (await byTestId(page3, "name")).fill(buyer.name);
  await (await byTestId(page3, "email")).fill(buyer.email);
  await (await byTestId(page3, "password")).fill(buyer.password);
  await (await byTestId(page3, "signup-submit")).click();
  await byTestId(page3, "confirm-email");
  await page3.goto(await emailLink(buyer.email));
  await (await byTestId(page3, "email")).fill(buyer.email);
  await (await byTestId(page3, "password")).fill(buyer.password);
  await (await byTestId(page3, "signin-submit")).click();
  if (!(await (await byTestId(page3, "confirm-when")).textContent())?.endsWith("11:00")) throw new Error("confirmação sem o horário escolhido");
  step("cliente escolhe serviço, qualquer profissional e horário; cria a conta, confirma o e-mail e volta para a confirmação");
  await (await byTestId(page3, "phone")).fill("11 95555-4444");
  await (await byTestId(page3, "book")).click();
  // A barbearia desligou a confirmação automática lá em cima (Dados e regras): fica aguardando.
  if ((await (await byTestId(page3, "done-title")).textContent()) !== "Pedido enviado") throw new Error("agendamento do cliente");
  await page3.screenshot({ path: `${SHOTS}19-cliente-pronto.png` });
  await (await byTestId(page3, "go-mine")).click();
  if ((await (await byTestId(page3, "mine-status-11:00")).textContent()) !== "Aguardando confirmação") throw new Error("meus horários");
  step("cliente agenda e vê em 'Meus horários' (aguardando a barbearia)");

  await page.reload();
  await (await byTestId(page, `appt-${buyer.name}-11:00`)).click();
  await (await byTestId(page, "status-confirmed")).click();
  await byTestId(page, `appt-${buyer.name}-11:00`);
  await page3.reload();
  await page3.waitForFunction(() => document.querySelector('[data-testid="mine-status-11:00"]')?.textContent === "Confirmado", null, { timeout: 10_000 });
  step("o pedido aparece na agenda da barbearia; o dono confirma e o cliente vê 'Confirmado'");

  // Fase 3, entrega 3c: aba Clientes (computador: lista à esquerda, ficha à direita).
  await tab(page, "clientes");
  await (await byTestId(page, "cust-search")).fill("Joana");
  await (await byTestId(page, `cust-${buyer.name}`)).click();
  await page.getByTestId("cust-name-title").filter({ visible: true, hasText: "Joana Cliente" }).waitFor({ timeout: 10_000 });
  await page.getByText("Usa o app").filter({ visible: true }).waitFor();
  await (await byTestId(page, "cust-notes")).fill("Prefere máquina 2");
  await (await byTestId(page, "cust-notes-save")).click();
  await page.getByText("Salvo.").filter({ visible: true }).waitFor();
  await (await byTestId(page, "cust-edit")).click();
  await (await byTestId(page, "cust-phone")).fill("11 95555-0000");
  await (await byTestId(page, "cust-save")).click();
  await page.getByText("11 95555-0000", { exact: true }).filter({ visible: true }).first().waitFor();
  await page.screenshot({ path: `${SHOTS}16c-clientes-desktop.png` });
  step("aba Clientes: busca, ficha ao lado com 'Usa o app', observações salvas e telefone editado");
  await (await byTestId(page, "new-customer")).click();
  await (await byTestId(page, "nc-name")).fill("Carlos Balcão");
  await (await byTestId(page, "nc-phone")).fill("11 95555-0000");
  await (await byTestId(page, "nc-submit")).click();
  await page.getByText("Este telefone já é de Joana Cliente").filter({ visible: true }).waitFor();
  await (await byTestId(page, "nc-phone")).fill("11 94444-3333");
  await (await byTestId(page, "nc-submit")).click();
  await page.getByTestId("cust-name-title").filter({ visible: true, hasText: "Carlos Balcão" }).waitFor({ timeout: 10_000 });
  await (await byTestId(page, "cust-schedule")).click();
  // Na tela de agendamento, o cliente já aparece escolhido.
  await byTestId(page, "na-services-Barba");
  await page.getByText("Carlos Balcão").filter({ visible: true }).first().waitFor({ timeout: 10_000 });
  step("novo cliente: telefone repetido avisa de quem é; 'Agendar' na ficha abre o agendamento com ele escolhido");
  await tab(page, "agenda");

  const mineCard = await byTestId(page3, "mine-11:00");
  await mineCard.getByRole("button", { name: "Cancelar horário" }).click();
  await mineCard.getByRole("button", { name: "Sim, cancelar" }).click();
  await page3.waitForFunction(() => document.querySelector('[data-testid="mine-status-11:00"]')?.textContent === "Cancelado", null, { timeout: 10_000 });
  await page3.screenshot({ path: `${SHOTS}20-cliente-meus-horarios.png`, fullPage: true });
  step("cliente cancela pelo app dentro do prazo");
  {
    const db2 = new pg.Client({ connectionString: DB });
    await db2.connect();
    const { rows } = await db2.query(`select payload->>'template' as t from outbox_events where payload->>'to' = $1 and payload->>'template' like 'appointment_%' order by id`, [buyer.email]);
    await db2.end();
    const got = rows.map((r) => r.t).join(",");
    if (got !== "appointment_received,appointment_confirmed,appointment_cancelled") throw new Error(`e-mails do agendamento: ${got}`);
    step("cliente recebe e-mails: pedido recebido, confirmado e cancelado");
  }
  await ctx3.close();

  // Dono marca a localização estando na barbearia (GPS do aparelho).
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: -23.5614, longitude: -46.6559 });
  await tab(page, "mais");
  await (await byTestId(page, "go-settings")).click();
  await (await byTestId(page, "org-location-here")).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="org-location-set"]')?.textContent?.includes("-23.56140"), null, { timeout: 10_000 });
  step("dono marca a localização da barbearia pelo GPS do aparelho");

  await page.goto(WEB);
  if ((await (await byTestId(page, "org-title")).textContent()) !== shopName) throw new Error("início não voltou para a última barbearia");
  step("abrir o app volta direto para a última barbearia");
  await page.screenshot({ path: `${SHOTS}06-hoje-desktop.png` });
  await tab(page, "mais");
  await (await byTestId(page, "go-switch")).click();
  await byTestId(page, `ctx-org-${slug}`);
  step("troca de barbearia lista a barbearia com a função de proprietário");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${SHOTS}07-barbearias-celular.png`, fullPage: true });
  await (await byTestId(page, `ctx-org-${slug}`)).click();
  await byTestId(page, "org-switcher");
  await page.screenshot({ path: `${SHOTS}08-hoje-celular.png` });
  await tab(page, "mais");
  await byTestId(page, "go-settings");
  await page.screenshot({ path: `${SHOTS}08b-mais-celular.png` });
  await (await byTestId(page, "go-settings")).click();
  await byTestId(page, "sec-rules");
  await page.screenshot({ path: `${SHOTS}09-configuracoes-celular.png`, fullPage: true });
  await (await byTestId(page, "back")).click();
  await (await byTestId(page, "go-services")).click();
  await byTestId(page, "service-Barba");
  await page.screenshot({ path: `${SHOTS}10-servicos-celular.png` });
  await tab(page, "mais");
  await (await byTestId(page, "go-hours")).click();
  await byTestId(page, "day-1");
  await page.screenshot({ path: `${SHOTS}14-horarios-celular.png` });
  await tab(page, "agenda");
  await byTestId(page, "agenda-date");
  await page.screenshot({ path: `${SHOTS}17-agenda-celular.png` });
  step("layout de celular: abas em pílula, Mais, Serviços, Horários e Agenda");

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`${WEB}/conta`);
  if ((await (await byTestId(page, "account-email")).textContent()) !== user.email) throw new Error("conta errada");
  // DELETE pelo navegador (CORS): único dono não pode excluir a conta, e a mensagem aparece.
  await (await byTestId(page, "delete-start")).click();
  await (await byTestId(page, "delete-confirm")).click();
  await page.getByText("único proprietário").filter({ visible: true }).waitFor({ timeout: 10_000 });
  step("exclusão de conta pelo navegador chega à API (bloqueada por ser único dono)");
  await (await byTestId(page, "signout")).click();
  await page.waitForURL(/\/entrar/, { timeout: 15_000 });
  await page.goto(WEB);
  await page.waitForURL(/\/entrar/, { timeout: 15_000 });
  step("sair encerra a sessão e protege as rotas de novo");

  // 400 (jornada fora do funcionamento), 401/403 (sessão), 404 (CEP inexistente) e 409 (exclusão
  // bloqueada) são respostas esperadas dos testes acima.
  const relevant = consoleErrors.filter((e) => !/status of 40[01349]/.test(e));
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
