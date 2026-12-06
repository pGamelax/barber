# CLAUDE.md — regras permanentes do projeto

Plataforma SaaS multi-tenant para barbearias (nome provisório: Barber). Leia `docs/` antes de mudar arquitetura.
O responsável pelo produto aprova fases e decisões; o Claude atua como arquiteto e desenvolvedor.

## Stack (não trocar sem ADR aprovado em docs/DECISIONS.md)
- API: Fastify + TypeScript, monólito modular (`apps/api`), processos `api` e `worker` na mesma imagem.
- Banco: PostgreSQL 16, Drizzle ORM, migrations SQL versionadas em `apps/api/drizzle/`.
- Auth: Better Auth (somente autenticação; organizações/funções são do domínio).
- Fila: pg-boss + outbox no PostgreSQL. **Sem Redis** (ADR-028).
- Arquivos: Cloudflare R2 (emulador local em aberto, P-28). E-mail: Resend.
- Apps: Expo (mobile único) e Next.js (admin, web pública).
- Produção: VPS única com Docker Compose; nenhum build na VPS (ADR-029).

## Regras de execução
1. Não implementar tudo de uma vez: seguir `docs/ROADMAP.md` por fase; não iniciar a próxima fase sem aprovação explícita.
2. Não inventar requisitos. Decisão importante ausente → recomendar, justificar e registrar como pendente em `DECISIONS.md`.
3. Não trocar tecnologias nem adicionar dependências sem justificativa (registrar no PR).
4. Não modificar arquivos não relacionados à tarefa; não remover funcionalidades sem autorização.
5. Sem dados fictícios em funcionalidades de produção (seeds só em dev/testes).
6. Nunca ignorar erros de TypeScript, testes ou migrations. `pnpm check` precisa passar antes de commit.
7. Testes junto com a funcionalidade, no mesmo PR. Interface funcionando não é critério de conclusão.
8. Segurança e integridade dos dados acima de velocidade.
9. Atualizar `docs/PROGRESS.md` a cada tarefa concluída; decisões arquiteturais viram ADR em `DECISIONS.md`.
10. Trabalhar em branch (`feat/…`, `fix/…`, `docs/…`) e abrir PR; nunca commitar direto na `main`.

## Invariantes de banco (inegociáveis)
- Toda tabela de tenant: `organization_id not null`, `unique (id, organization_id)` quando referenciada, FKs compostas, **RLS habilitada e forçada**, testes de isolamento no mesmo PR.
- A API acessa o banco como `barber_app` (`NOSUPERUSER NOBYPASSRLS`), sempre via `withDbContext` (transação + `set_config(..., true)`). Sem contexto → zero linhas.
- Sobreposição de agendamentos é impedida pela constraint `appointments_no_overlap`; o erro `23P01` vira `409 SLOT_UNAVAILABLE`.
- Agendamento só é gravado por `insertAppointment()` (trava o barbeiro antes; ADR-038). Nunca inserir em `appointments` direto.
- Migration aplicada nunca é editada; correção = nova migration.
- Dinheiro em centavos inteiros; instantes em `timestamptz`; fuso IANA da organização.
- Nenhuma credencial de banco/R2 nos apps.

## Comandos
Ver README.md (seção "Desenvolvimento").
