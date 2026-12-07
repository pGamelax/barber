# Barber Marketplace (nome provisório)

Plataforma comercial para barbearias composta por:

- **Aplicativo mobile único** (Expo / React Native) para clientes, barbeiros, gerentes e proprietários — a interface se adapta às funções do usuário.
- **SaaS multi-tenant**: cada barbearia (organização) gerencia sua operação de forma isolada.
- **Marketplace público**: descoberta de barbearias por localização, serviços e avaliações, com agendamento.
- **Painel administrativo web** (Next.js) para a gestão da plataforma (SUPER_ADMIN).

Monetização: assinatura mensal paga pelas barbearias.

Ordem de lançamento (ADR-030): gestão da barbearia + agenda + link próprio de agendamento primeiro; marketplace e pagamento online depois do lançamento.

## Status

**Fase atual: FASE 1 — Fundação (em andamento).** Veja [docs/PROGRESS.md](docs/PROGRESS.md).

## Stack

| Camada | Tecnologias |
|---|---|
| Mobile | Expo, React Native, TypeScript, Expo Router, TanStack Query, Zustand (somente contexto ativo), React Hook Form, Zod, Expo Notifications |
| API | Fastify, TypeScript, Zod, Better Auth — monólito modular (processos `api` e `worker`) |
| Dados | PostgreSQL 16 (btree_gist, RLS como defesa adicional; PostGIS com o marketplace), Drizzle ORM e migrations versionadas |
| Assíncrono | pg-boss (fila no próprio PostgreSQL), outbox transacional — sem Redis (ADR-028) |
| Arquivos | Cloudflare R2 (URLs pré-assinadas, CDN) |
| Web | Next.js, TypeScript, Tailwind CSS (admin e web pública) |
| Infra | VPS única com Docker Compose (ADR-029), GitHub Actions (CI/CD, imagens no GHCR), WAL-G + dumps criptografados no R2 |

Regra central: **apps só falam com a API**; nenhum app tem credencial de banco ou R2.

## Estrutura do repositório (planejada)

```
barber/
├─ apps/
│  ├─ api/          # Fastify — monólito modular (api + worker), Drizzle, Better Auth
│  ├─ mobile/       # Expo — app único
│  ├─ admin/        # Next.js — painel SUPER_ADMIN
│  └─ web/          # Next.js — páginas públicas /barbearia/[slug] (Fase 3)
├─ packages/
│  ├─ shared/       # schemas Zod, enums, códigos de erro, regras puras
│  └─ api-client/   # cliente HTTP tipado da API
├─ infra/
│  ├─ docker/       # compose de desenvolvimento (PostgreSQL) e de produção
│  ├─ postgres/     # papéis de banco
│  └─ backup/       # dump, criptografia, envio ao R2, teste de restauração
└─ docs/
```

Detalhes em [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Documentação

| Documento | Conteúdo |
|---|---|
| [docs/PRODUCT.md](docs/PRODUCT.md) | Visão do produto, perfis, funcionalidades, regras de negócio |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Arquitetura, diretórios, autenticação, autorização, filas, armazenamento, backups, custos |
| [docs/DATABASE.md](docs/DATABASE.md) | Modelo de dados, RLS, relacionamentos, regras de agendamento, migrations |
| [docs/SECURITY.md](docs/SECURITY.md) | Ameaças, autenticação, autorização, segredos, R2, webhooks, LGPD |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Fases, entregas e critérios de aceitação |
| [docs/DECISIONS.md](docs/DECISIONS.md) | ADRs e decisões pendentes de aprovação |
| [docs/PROGRESS.md](docs/PROGRESS.md) | Andamento, riscos, testes, problemas conhecidos, próximas tarefas |

## Pré-requisitos de desenvolvimento (a partir da Fase 1)

- Node.js LTS (22.x) e pnpm
- Docker Desktop (WSL2 no Windows) — PostgreSQL local
- Conta Expo (EAS) para development builds (push não funciona no Expo Go)
- Git e conta no GitHub
- Conta Cloudflare (R2) a partir da Fase 2

## Desenvolvimento

```bash
pnpm install
docker compose -f infra/docker/compose.dev.yml up -d   # PostgreSQL (com papéis e banco)
cp apps/api/.env.example apps/api/.env                  # preencha BETTER_AUTH_SECRET (openssl rand -base64 32)
cp apps/api/.env.worker.example apps/api/.env.worker
MIGRATOR_DATABASE_URL=postgres://barber_migrator:migrator@localhost:5432/barber pnpm db:migrate
pnpm dev:api                                            # http://localhost:3333/health
pnpm --filter @barber/api worker                        # outbox, e-mails (no log, sem RESEND_API_KEY) e manutenção
```

| Comando | O que faz |
|---|---|
| `pnpm check` | lint + typecheck + todos os testes (obrigatório antes de commit) |
| `MIGRATOR_DATABASE_URL=... pnpm --filter @barber/api admin:grant <email>` | concede SUPER_ADMIN a uma conta existente (ela ainda precisa ativar 2FA) |
| `docker build -f apps/api/Dockerfile -t barber-api .` | imagem única: `api` (padrão), `worker` e `migrate` |
| `pnpm test` | recria o banco `barber_test` do zero, aplica as migrations e roda os testes |
| `pnpm --filter @barber/api db:generate` | gera migration a partir do schema Drizzle |
| `pnpm --filter @barber/api exec drizzle-kit generate --custom --name=x` | migration SQL manual (RLS, triggers, constraints) |

Os testes precisam de um PostgreSQL 16 acessível como superusuário (`TEST_SUPERUSER_URL`, padrão `postgres://postgres:postgres@localhost:5432/postgres`, que é o do compose).

### App (celular e navegador)

```bash
cp apps/mobile/.env.example apps/mobile/.env      # EXPO_PUBLIC_API_URL=http://localhost:3333
pnpm --filter @barber/mobile web                  # abre no navegador: http://localhost:8081
pnpm --filter @barber/mobile start                # QR code para o app Expo Go / development build

# App do cliente (agendar pelo link da barbearia, ADR-043)
cp apps/cliente/.env.example apps/cliente/.env
pnpm --filter @barber/cliente web                 # http://localhost:8082/b/<slug-da-barbearia>
```

No `apps/api/.env`, `TRUSTED_ORIGINS` precisa incluir `http://localhost:8081` (navegador) e `barber://` (celular); fora de produção, endereços da rede local (localhost, 192.168.x, Expo Go) já são aceitos.

> **Depois de todo `git pull`:** `pnpm install` e `pnpm db:migrate` (com `MIGRATOR_DATABASE_URL`). Se a API responder "Banco de dados desatualizado", é isso que falta.
>
> Para testar o app do cliente, a barbearia precisa estar publicada: por enquanto, `update organizations set is_published = true where slug = '...'` (o botão de publicar vem na entrega 3).
No celular físico, use em `EXPO_PUBLIC_API_URL` o IP da sua máquina na rede (ex.: `http://192.168.0.10:3333`).

Teste ponta a ponta da versão web (Chrome real; API, worker e build web rodando):

```bash
pnpm --filter @barber/mobile build:web && node scripts/serve-static.mjs apps/mobile/dist 8081 &
pnpm --filter @barber/cliente build:web && node scripts/serve-static.mjs apps/cliente/dist 8082 &
E2E_DB_URL=postgres://postgres:postgres@localhost:5432/barber pnpm --filter @barber/mobile exec tsx e2e/web-flow.mts
E2E_DB_URL=postgres://postgres:postgres@localhost:5432/barber pnpm --filter @barber/mobile exec tsx e2e/setup-flow.mts   # assistente de configuração
```

### Painel admin

```bash
cp apps/admin/.env.example apps/admin/.env.local      # NEXT_PUBLIC_API_URL=http://localhost:3333
pnpm --filter @barber/admin dev                       # http://localhost:3000
MIGRATOR_DATABASE_URL=... pnpm --filter @barber/api admin:grant voce@email.com
```

Na primeira entrada o painel pede para ativar a verificação em duas etapas (app autenticador).
Conta de administrador não pode ter login com Google/Apple (ADR-035).

### Backups

Ver [infra/backup/README.md](infra/backup/README.md).

### Papéis de banco

| Papel | Quem usa | Observação |
|---|---|---|
| `barber_migrator` | `pnpm db:migrate` | dono das tabelas; nunca usado pela API |
| `barber_app` | API | sem `BYPASSRLS`; sempre via `withDbContext` |
| `barber_worker` | worker | `BYPASSRLS`, grants mínimos |
| `barber_definer` | ninguém (NOLOGIN) | dono das funções `SECURITY DEFINER` usadas pela RLS |
| `barber_backup` | backup (`pg_dump`) | só leitura de tudo (`pg_read_all_data`, ignora RLS); NOLOGIN sem senha |

Criados por `infra/postgres/init/01-roles.sh` (idempotente).

### Push no celular (Expo, ADR-052)

O Expo Go não recebe push (desde o SDK 53): é preciso um *development build*. Sem a configuração abaixo os apps funcionam normalmente, só sem push.

1. Conta gratuita em expo.dev. Em `apps/mobile` e em `apps/cliente`: `npx eas-cli login` e `npx eas-cli init` (grava `extra.eas.projectId` no `app.json`; não é segredo, pode ir para o Git).
2. Android: crie um projeto no Firebase, gere a chave de conta de serviço do FCM v1 e envie em expo.dev › projeto › Credentials (ou `npx eas-cli credentials`).
3. iOS: conta Apple Developer; o `eas build` cria a chave de push (APNs) sozinho.
4. Gere e instale o app de desenvolvimento: `npx eas-cli build --profile development --platform android` (ou `ios`) e rode `npx expo start --dev-client`.
5. Opcional: se ativar "Enhanced security for push" no expo.dev, ponha o token em `EXPO_ACCESS_TOKEN` no `.env.worker`.

A gestão pede a permissão ao entrar; o app do cliente, logo depois de marcar um horário. Os avisos saem pelo worker (fila `push`).

### Assinatura (Asaas, ADR-053)

Sem esta configuração a tela Assinatura mostra "em breve" e o teste grátis segue normal.

1. Crie a conta de **sandbox** em sandbox.asaas.com e gere a chave de API (começa com `$aact_hmlg_`).
2. No `apps/api/.env` **e** no `apps/api/.env.worker` (nunca no repositório):
   ```
   ASAAS_API_KEY=$aact_hmlg_...
   ASAAS_ENV=sandbox
   BILLING_BASE_CENTS=4990        # valor base por mês, em centavos
   BILLING_PER_BARBER_CENTS=1990  # valor por profissional ativo, em centavos
   ```
   e, só no `apps/api/.env`, `ASAAS_WEBHOOK_TOKEN=` com um texto aleatório de 32+ caracteres.
3. No painel do Asaas › Integrações › Webhooks: URL `https://<sua-api>/v1/webhooks/asaas`, o mesmo token em "Token de autenticação", e os eventos de **cobrança** (`PAYMENT_*`) e de **assinatura** (`SUBSCRIPTION_*`). Em desenvolvimento a API precisa de um endereço público (ex.: um túnel como cloudflared ou ngrok) para o Asaas chegar até ela.
4. Produção: chave `$aact_prod_` e `ASAAS_ENV=production`.

### E-mail (Resend)

1. No Resend, adicione o domínio (testes: `clashdata.pro`) e crie no DNS os registros SPF/DKIM que ele mostrar; espere o status **Verified**.
2. Crie uma API key com permissão **Sending access** restrita a esse domínio.
3. No `.env.worker` (nunca no repositório): `RESEND_API_KEY=re_...` e `EMAIL_FROM=Barber <nao-responda@clashdata.pro>`.

Sem a chave, o worker só registra os e-mails no log (útil em desenvolvimento). Em produção ele não sobe sem a chave.
