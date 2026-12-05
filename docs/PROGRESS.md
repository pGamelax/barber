# PROGRESS

**Última atualização:** 2026-12-05
**Fase atual:** FASE 0 — Planejamento — **revisão 2 concluída, aguardando aprovação** para iniciar a FASE 1.

## Histórico

| Data | Evento |
|---|---|
| 2026-12-04 | Fase 0, revisão 1: arquitetura baseada em Supabase |
| 2026-12-05 | Fase 0, revisão 2: Supabase substituído por backend próprio (Fastify, PostgreSQL, Drizzle, Better Auth, Redis, BullMQ, R2, Docker) — ADR-018. Requisitos funcionais, regras e perfis inalterados ([PRODUCT.md](PRODUCT.md) sem mudanças) |

## Concluído

### Fase 0 (revisão 2)
- [x] Nova arquitetura (monólito modular, API como único acesso ao banco) — [ARCHITECTURE.md](ARCHITECTURE.md)
- [x] Proposta de estrutura de diretórios — [ARCHITECTURE.md §2](ARCHITECTURE.md#2-estrutura-de-diretórios-proposta)
- [x] Autenticação (Better Auth) e autorização (API + RLS) — [ARCHITECTURE.md §4–5](ARCHITECTURE.md#4-autenticação-better-auth), [SECURITY.md](SECURITY.md)
- [x] Filas (outbox + BullMQ) e armazenamento (R2) — [ARCHITECTURE.md §6–7](ARCHITECTURE.md#6-armazenamento-cloudflare-r2)
- [x] Backups e recuperação — [ARCHITECTURE.md §9](ARCHITECTURE.md#9-backups-e-recuperação)
- [x] Modelo de dados com papéis de banco, RLS, `files`, `outbox_events`, `idempotency_keys` — [DATABASE.md](DATABASE.md)
- [x] Regras de agendamento adaptadas (serviço TypeScript + constraint no banco) — [DATABASE.md §8](DATABASE.md#8-módulo-de-agendamento)
- [x] Roadmap revisado — [ROADMAP.md](ROADMAP.md)
- [x] ADRs novos/substituídos e pendências — [DECISIONS.md](DECISIONS.md)
- [x] Custos operacionais — [ARCHITECTURE.md §16](ARCHITECTURE.md#16-custos-operacionais)

## Pendente

- Aprovação da revisão 2.
- Decisões bloqueantes da Fase 1: **P-13, P-16, P-17 (dev), P-24, P-27, P-28** (e, se possível, P-10, P-11 trial, P-22, P-29).
- Fases 1–7 ([ROADMAP.md](ROADMAP.md)).

## Testes realizados

Nenhum — a Fase 0 é exclusivamente de planejamento; não há código.

## Riscos técnicos

| # | Risco | Impacto | Mitigação |
|---|---|---|---|
| R1 | Reservas duplicadas sob concorrência | Alto | Constraint de exclusão (ADR-005) + teste de concorrência obrigatório |
| R2 | Vazamento entre barbearias por filtro esquecido na API | Crítico | RLS forçada como segunda camada (ADR-021), FKs compostas, testes de isolamento na API e no banco |
| R3 | Consulta feita fora de `withDbContext` ou com o papel errado | Alto | Falha fechada (zero linhas), repositórios recebem contexto obrigatório, lint/revisão, teste de catálogo de papéis |
| R4 | Responsabilidade própria pela autenticação (antes do Supabase) | Alto | Better Auth mantido atualizado, rate limit, verificação de e-mail, 2FA para admin, testes de fluxo |
| R5 | Perda de dados / backup que não restaura | Crítico | PITR + dump criptografado no R2 + teste de restauração semanal automatizado + simulação de desastre na Fase 7 |
| R6 | Jobs perdidos ou executados antes do commit | Alto | Outbox transacional, `jobId` determinístico, handlers idempotentes, reconciliação a partir do PostgreSQL |
| R7 | Redis indisponível | Médio | API continua respondendo (filas atrasam); outbox acumula e é reenviado; rate limit com fallback em memória |
| R8 | Bugs de fuso horário/DST (cálculo agora em TypeScript) | Alto | Função pura com testes de fuso e DST; datas sempre com offset |
| R9 | Esgotamento de conexões PostgreSQL (uma transação por requisição) | Médio | Pool dimensionado por processo, pooler em modo transação, timeouts de transação |
| R10 | Webhooks duplicados, fora de ordem ou forjados | Alto | Assinatura sobre corpo bruto, eventos únicos, estados que só avançam, consulta ao gateway |
| R11 | Uploads abusivos ou maliciosos | Médio | Chave definida pelo servidor, URL curta com tamanho/tipo assinados, verificação pós-upload, limpeza |
| R12 | Divergência entre schema Drizzle e migrations customizadas | Médio | CI aplica migrations do zero e verifica sincronia; recursos SQL documentados no schema |
| R13 | Carga operacional para equipe pequena (deploy, banco, filas, alertas) | Alto | Serviços gerenciados (P-17), um único monólito, runbooks, alertas mínimos desde o início |
| R14 | Modelo de recebimento de pagamentos (intermediação financeira) | Alto (regulatório) | Subcontas/split no gateway (P-02); validação jurídica/contábil |
| R15 | Assinatura vendida no app iOS | Alto (rejeição) | Venda fora do app (P-03) |
| R16 | Monorepo pnpm + Metro/Expo | Médio | `node-linker=hoisted`, validação no início da Fase 1 |
| R17 | LGPD e exigências das lojas | Médio | Exclusão de conta na Fase 1, minimização, logs com redação, backups com retenção definida |
| R18 | Cookies/CORS entre domínios do admin e da API | Médio | API no mesmo site (subdomínio ou rewrite), P-15 definido cedo |

Custos financeiros e operacionais: [ARCHITECTURE.md §16](ARCHITECTURE.md#16-custos-operacionais).

## Problemas conhecidos

Nenhum.

## Próximas tarefas (após aprovação)

1. Git/GitHub, monorepo e compose de desenvolvimento (Fase 1.1).
2. Base da API Fastify, Drizzle e `withDbContext` (1.2).
3. Migrations de fundação com papéis, RLS e testes de isolamento (1.3).
4. Better Auth, guards e endpoints de identidade (1.4).
5. Worker/outbox e uploads R2 (1.5).
6. App Expo e painel admin (1.6–1.7).
7. CI e backup de dev com teste de restauração (1.8).
