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
│  ├─ docker/       # compose de desenvolvimento (PostgreSQL, MinIO, Mailpit) e de produção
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
- Docker Desktop (WSL2 no Windows) — PostgreSQL, MinIO e Mailpit locais
- Conta Expo (EAS) para development builds (push não funciona no Expo Go)
- Git e conta no GitHub
- Conta Cloudflare (R2) a partir da Fase 2

## Desenvolvimento

```bash
pnpm install
docker compose -f infra/docker/compose.dev.yml up -d   # PostgreSQL (com papéis e banco), Mailpit, MinIO
cp apps/api/.env.example apps/api/.env                  # preencha BETTER_AUTH_SECRET (openssl rand -base64 32)
MIGRATOR_DATABASE_URL=postgres://barber_migrator:migrator@localhost:5432/barber pnpm db:migrate
pnpm dev:api                                            # http://localhost:3333/health
```

| Comando | O que faz |
|---|---|
| `pnpm check` | typecheck + todos os testes (obrigatório antes de commit) |
| `pnpm test` | recria o banco `barber_test` do zero, aplica as migrations e roda os testes |
| `pnpm --filter @barber/api db:generate` | gera migration a partir do schema Drizzle |
| `pnpm --filter @barber/api exec drizzle-kit generate --custom --name=x` | migration SQL manual (RLS, triggers, constraints) |

Os testes precisam de um PostgreSQL 16 acessível como superusuário (`TEST_SUPERUSER_URL`, padrão `postgres://postgres:postgres@localhost:5432/postgres`, que é o do compose).

### Papéis de banco

| Papel | Quem usa | Observação |
|---|---|---|
| `barber_migrator` | `pnpm db:migrate` | dono das tabelas; nunca usado pela API |
| `barber_app` | API | sem `BYPASSRLS`; sempre via `withDbContext` |
| `barber_worker` | worker | `BYPASSRLS`, grants mínimos |
| `barber_definer` | ninguém (NOLOGIN) | dono das funções `SECURITY DEFINER` usadas pela RLS |

Criados por `infra/postgres/init/01-roles.sh` (idempotente).
