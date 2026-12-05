# Barber Marketplace (nome provisório)

Plataforma comercial para barbearias composta por:

- **Aplicativo mobile único** (Expo / React Native) para clientes, barbeiros, gerentes e proprietários — a interface se adapta às funções do usuário.
- **SaaS multi-tenant**: cada barbearia (organização) gerencia sua operação de forma isolada.
- **Marketplace público**: descoberta de barbearias por localização, serviços e avaliações, com agendamento.
- **Painel administrativo web** (Next.js) para a gestão da plataforma (SUPER_ADMIN).

Monetização: assinatura mensal paga pelas barbearias.

## Status

**Fase atual: FASE 0 — Planejamento (revisão 2, aguardando aprovação).**
A revisão 2 substitui o Supabase por backend próprio. Nenhum código foi criado. Veja [docs/PROGRESS.md](docs/PROGRESS.md).

## Stack

| Camada | Tecnologias |
|---|---|
| Mobile | Expo, React Native, TypeScript, Expo Router, TanStack Query, Zustand (somente contexto ativo), React Hook Form, Zod, Expo Notifications |
| API | Fastify, TypeScript, Zod, Better Auth — monólito modular (processos `api` e `worker`) |
| Dados | PostgreSQL (PostGIS, btree_gist, RLS como defesa adicional), Drizzle ORM e migrations versionadas |
| Assíncrono | Redis + BullMQ, outbox transacional |
| Arquivos | Cloudflare R2 (URLs pré-assinadas, CDN) |
| Web | Next.js, TypeScript, Tailwind CSS (admin e web pública) |
| Infra | Docker, GitHub Actions (CI/CD), ambientes dev e prod, backups com PITR + dumps criptografados no R2 |

Regra central: **apps só falam com a API**; nenhum app tem credencial de banco, Redis ou R2.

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
│  ├─ docker/       # compose de desenvolvimento (PostgreSQL, Redis, MinIO, Mailpit)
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
- Docker Desktop (WSL2 no Windows) — PostgreSQL, Redis, MinIO e Mailpit locais
- Conta Expo (EAS) para development builds (push não funciona no Expo Go)
- Git e conta no GitHub
- Conta Cloudflare (R2) a partir da Fase 2

Os comandos de setup serão documentados aqui ao final da Fase 1.
