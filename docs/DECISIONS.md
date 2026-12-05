# DECISIONS

Parte 1: decisões arquiteturais (ADRs).
Parte 2: decisões que precisam de aprovação do responsável pelo produto.

Status: **Proposta** · **Aprovada** · **Substituída**.

---

## Parte 1 — Decisões arquiteturais

### ADR-018 — Backend próprio no lugar do Supabase
**Status:** Aprovada (decisão do responsável pelo produto, revisão 2 da Fase 0)
**Decisão:** substituir Supabase por Fastify + TypeScript, PostgreSQL, Drizzle ORM, Better Auth, Redis, BullMQ, Cloudflare R2 e Docker. Expo e Next.js mantidos. Toda comunicação dos apps com o banco passa pela API.
**Consequências:** mais controle (sem dependência de plataforma, regras na API, custos previsíveis); em troca, a equipe passa a operar autenticação, banco, filas, backups, deploy e monitoramento (ARCHITECTURE §16). Requisitos funcionais, regras de negócio e perfis inalterados.

### ADR-019 — Monólito modular com dois processos
**Status:** Proposta
**Decisão:** um único projeto `apps/api` organizado por módulos de domínio, com dois processos do mesmo código/imagem: `api` (HTTP) e `worker` (BullMQ). Módulos se comunicam por serviços públicos (`index.ts`) e eventos do outbox; fronteiras verificadas por lint.
**Alternativas descartadas:** microserviços (complexidade operacional sem benefício no estágio atual); worker dentro do processo HTTP (jobs competiriam com requisições e reinícios do deploy interromperiam jobs).

### ADR-020 — Better Auth apenas para autenticação
**Status:** Proposta
**Decisão:** Better Auth gerencia contas, sessões, OAuth, verificação de e-mail, redefinição de senha e 2FA. Organizações, vínculos, funções e permissões são modelados no domínio, **sem** o plugin `organization`.
**Justificativa:** o domínio exige perfis profissionais (`barbers`), FKs compostas, RLS e permissões configuráveis por organização; acoplar isso ao schema de um plugin de autenticação limitaria o modelo e dificultaria trocar a biblioteca.

### ADR-021 — RLS como defesa adicional, com contexto por transação
**Status:** Proposta
**Decisão:** a API conecta como `barber_app` (`NOBYPASSRLS`); cada operação roda em transação com `app.user_id`, `app.org_id` e `app.scope` definidos via `set_config(..., true)`. Policies garantem isolamento entre organizações, escopo do cliente e leitura pública; a distinção OWNER/MANAGER/BARBER fica na API. O worker usa `barber_worker` (`BYPASSRLS`) com grants mínimos.
**Justificativa:** um esquecimento de filtro na API não vaza dados de outra organização (falha fechada). Variáveis locais à transação são seguras com pool de conexões.
**Custo:** uma transação por operação e disciplina de usar sempre `withDbContext` (garantido por lint/revisão e testes).

### ADR-022 — Drizzle ORM com migrations SQL versionadas
**Status:** Proposta
**Decisão:** schema em TypeScript; `drizzle-kit generate` produz SQL versionado; extensões, papéis, grants, RLS, constraints de exclusão, triggers e PostGIS em migrations SQL customizadas na mesma sequência. `push` proibido fora do ambiente local; migrations aplicadas por job dedicado antes do deploy.

### ADR-023 — Outbox transacional + BullMQ; Redis não é fonte da verdade
**Status:** Proposta
**Decisão:** eventos gravados em `outbox_events` na transação de negócio; relay publica no BullMQ com `jobId` determinístico; handlers idempotentes; jobs de reconciliação recriam lembretes/expirações a partir do PostgreSQL. Redis com `noeviction` e AOF.
**Substitui:** ADR-016 (outbox + pg_cron).

### ADR-024 — Arquivos no Cloudflare R2 com URLs pré-assinadas
**Status:** Proposta
**Decisão:** API S3 do R2; buckets público (CDN), privado e de backups; tabela `files`; chaves geradas pelo servidor; upload direto ao R2 por URL pré-assinada e confirmação na API. MinIO apenas em desenvolvimento local/CI (P-28).
**Justificativa:** o arquivo não passa pela API (menos carga e custo), sem custo de saída no R2, e a autorização continua na API.

### ADR-025 — Idempotência por chave
**Status:** Proposta
**Decisão:** cabeçalho `Idempotency-Key` em operações não idempotentes, persistido em `idempotency_keys` (PostgreSQL, não Redis) na mesma transação; webhooks idempotentes por `unique (provider, provider_event_id)`.

### ADR-026 — Backups em camadas com teste de restauração
**Status:** Proposta
**Decisão:** PITR do PostgreSQL (gerenciado ou pgBackRest) + dump lógico diário criptografado no R2 com retenção e imutabilidade + teste de restauração semanal automatizado. Metas: P-29.

### ADR-027 — Contrato da API
**Status:** Proposta
**Decisão:** REST `/v1`; schemas Zod de `packages/shared` validam entrada e **saída** via `fastify-type-provider-zod`; OpenAPI gerada; `packages/api-client` tipado consumido por mobile, admin e web.
**Alternativa descartada:** tRPC — acopla clientes ao servidor TypeScript e dificulta webhooks/integrações e versionamento públicos.

### ADRs mantidos da revisão 1

| ADR | Decisão | Status |
|---|---|---|
| ADR-001 | Monorepo pnpm workspaces (`apps/api`, `apps/mobile`, `apps/admin`, `apps/web`, `packages/shared`, `packages/api-client`), sem Turborepo inicialmente | Proposta |
| ADR-002 | Um único app mobile com navegação por contexto | Proposta |
| ADR-003 | Multi-tenancy por linha (`organization_id`), FKs compostas — agora com escopo na API + RLS (ADR-021) | Proposta (atualizada) |
| ADR-004 | Funções por relacionamento (`platform_admins`, `organization_members`, `barbers`, `customers`); identidade em `users` do Better Auth | Proposta (atualizada) |
| ADR-005 | Constraint de exclusão `btree_gist` contra sobreposição de agendamentos | Proposta |
| ADR-006 | `timestamptz` + `time` com fuso IANA da organização; `@date-fns/tz` para conversões | Proposta (atualizada) |
| ADR-009 | Abstração `PaymentGateway`, agora em `modules/payments/gateway` | Proposta |
| ADR-011 | Dois apps Next.js: `admin` e `web` | Proposta |
| ADR-012 | Estilização mobile com `StyleSheet` + tokens próprios | Proposta |
| ADR-013 | Zustand apenas para o contexto ativo | Proposta |
| ADR-014 | Funções não vão para token/sessão; lidas do banco por requisição | Proposta |
| ADR-015 | Dinheiro em centavos inteiros | Proposta |

### ADRs substituídos

| ADR | Decisão anterior | Substituído por |
|---|---|---|
| ADR-007 | Lógica de agendamento em PL/pgSQL (RPC) | ADR-019: serviços TypeScript; banco mantém constraints e trigger de transições |
| ADR-008 | Leitura pública por RPC do Supabase | ADR-027 + ADR-021: `/v1/public/*` com schemas de resposta e escopo RLS `public` |
| ADR-010 | Nenhum cliente com service role | ADR-018: apps não têm nenhuma credencial de infraestrutura; só a API acessa o banco |
| ADR-016 | Outbox + pg_cron | ADR-023 |
| ADR-017 | Testes com pgTAP e Supabase local | ARCHITECTURE §14: Vitest com PostgreSQL/Redis/MinIO reais em Docker |

---

## Parte 2 — Decisões pendentes de aprovação

🔴 = bloqueia a Fase 1 · 🟡 = necessária antes da fase indicada.

### Novas ou alteradas na revisão 2

| ID | Tema | Recomendação | Quando |
|---|---|---|---|
| P-17 | Hospedagem de API, worker, PostgreSQL e Redis | **PostgreSQL gerenciado com PITR e PostGIS + Redis gerenciado persistente + containers em PaaS**, de preferência com região em São Paulo (latência). Avaliar por custo: AWS (RDS/ElastiCache/ECS em `sa-east-1`, mais caro e complexo), Fly.io (região `gru`, Postgres gerenciado próprio), Railway/Render (simples, sem região no Brasil — validar latência). VPS com Docker Compose é a opção mais barata, mas passa PITR, atualizações e failover para a equipe. | 🔴 Fase 1 (dev) / Fase 7 (prod) |
| P-27 | Provedor de e-mail transacional | Necessário agora (antes vinha do Supabase) para verificação de e-mail, redefinição de senha e convites. Amazon SES (menor custo) ou Resend (mais simples). | 🔴 Fase 1 |
| P-28 | MinIO no ambiente local/CI | Sim: emula o R2 sem rede nem credenciais reais; não vai para produção. Alternativa: bucket R2 de desenvolvimento. | 🔴 Fase 1 |
| P-29 | Metas de recuperação | RPO ≤ 5 min, RTO ≤ 2 h; retenção PITR 7–14 dias, dumps diários 35 dias, mensais 12 meses. | 🟡 Fase 1 (dev) / Fase 7 |
| P-15 | Domínios | Agora necessário para cookies e CORS: `api.<marca>`, `admin.<marca>`, `<marca>` (web pública), `cdn.<marca>` (R2). Em desenvolvimento, `localhost`. | 🟡 Fase 1 (admin) / Fase 3 |
| P-30 | Conta Cloudflare | Necessária para R2 e domínio de CDN; recomendável gerenciar o DNS na Cloudflare. | 🟡 Fase 2 |

### Mantidas da revisão 1

| ID | Tema | Recomendação | Quando |
|---|---|---|---|
| P-16 | Métodos de login | E-mail + senha, Google e Apple (obrigatório no iOS quando há login social) | 🔴 Fase 1 |
| P-13 | Barbeiro sem conta no app | Permitir (`barbers.user_id` nulo); vincular ao aceitar convite | 🔴 Fase 1 |
| P-24 | Cadastro de barbearia | Self-service pelo app, iniciando em trial | 🔴 Fase 1 |
| P-10 | Nome, marca e identidade visual | Definir nome/logotipo; aprovar direção visual (ARCHITECTURE §15) | 🟡 Fase 1 |
| P-11 | Planos, limites e trial | Planos iniciais, limites, trial (ex.: 14 dias) | 🟡 Fase 1 (trial) / 5 |
| P-22 | Idioma e moeda | pt-BR e BRL no lançamento | 🟡 Fase 1 |
| P-19 | Permissões configuráveis | Flags por organização: `managers_can_manage_staff`, `barbers_can_manage_own_availability`, `barbers_can_block_time` | 🟡 Fase 2 |
| P-09 | Geocodificação e mapas | Proprietário confirma o ponto no mapa; geocodificação Google ou Mapbox por custo | 🟡 Fase 2 |
| P-08 | Buffer entre atendimentos | Buffer opcional por serviço (default 0) | 🟡 Fase 2 |
| P-21 | Dados de clientes visíveis ao barbeiro | Nome, telefone e observações dos clientes com agendamento com ele | 🟡 Fase 2 |
| P-23 | OWNER ler auditoria da própria organização | Sim, somente leitura | 🟡 Fase 2 |
| P-14 | Agendamento pela web pública | Sim, sem exigir instalação do app | 🟡 Fase 3 |
| P-07 | Vários serviços por agendamento | Sim, um profissional, em sequência | 🟡 Fase 4 |
| P-05 | Confirmação automática | Configurável; padrão automática | 🟡 Fase 4 |
| P-06 | Expiração de pendentes de pagamento | 15 minutos (PIX) | 🟡 Fase 4 |
| P-20 | Agendamento manual fora do horário | Só OWNER/MANAGER com confirmação; sobreposição nunca | 🟡 Fase 4 |
| P-04 | Cancelamento e estorno | Janela padrão de 2 h, configurável; estorno integral dentro da janela | 🟡 Fase 4/5 |
| P-01 | Gateway de pagamento | Avaliar Asaas e Mercado Pago (PIX, cartão, split, recorrência); Pagar.me e Stripe como alternativas | 🟡 Fase 5 |
| P-02 | Quem recebe o pagamento do cliente | A barbearia diretamente (subconta/split); validar com contador/jurídico | 🟡 Fase 5 |
| P-03 | Canal de venda da assinatura | Fora do app (web), sem compra no iOS, para evitar exigência de In-App Purchase | 🟡 Fase 5 |
| P-12 | Inadimplência | Carência de 7 dias; depois oculto no marketplace, sem agendamento online, painel somente leitura; dados preservados | 🟡 Fase 5 |
| P-18 | Preço/duração por profissional | Pós-MVP | Pós-MVP |
| P-25 | Monitoramento de erros | Sentry (API, worker, apps) | 🟡 Fase 1 (recomendado) / 7 |
| P-26 | E2E mobile | Maestro | 🟡 Fase 7 |
