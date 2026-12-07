# ROADMAP

> Revisão 3 (2026-12-05): sem Redis (ADR-028), VPS única (ADR-029), SaaS + link próprio antes do marketplace e pagamento presencial no lançamento (ADR-030).
> Ordem nova: Fundação → Gestão → Agendamentos + link público → Assinatura e notificações → Lançamento → (pós-lançamento) Pagamento online, Marketplace, Avaliações e relatórios.

Cada fase só é concluída quando **todos** os critérios de aceitação forem verificados (testes passando no CI, documentação atualizada). Interface funcionando não é critério suficiente.

| Fase | Entrega | Situação |
|---|---|---|
| 0 | Planejamento | ✅ concluída (revisão 3) |
| 1 | Fundação: monorepo, API, banco, RLS, autenticação, worker, app e admin base | 🔄 em andamento |
| 2 | Gestão das barbearias | — |
| 3 | Agendamentos + link público de agendamento (antiga Fase 4 + parte da 3) | — |
| 4 | Assinatura SaaS (venda pela web) + notificações e lembretes | — |
| 5 | Lançamento: produção na VPS, backups, lojas (antiga Fase 7) | — |
| 6 | Pós-lançamento: pagamento online (PIX/cartão) | — |
| 7 | Pós-lançamento: marketplace (busca, PostGIS), avaliações, relatórios | — |

As seções abaixo mantêm o detalhamento da revisão 2; onde a ordem ou o escopo mudou, vale a tabela acima e as notas **[rev. 3]**.

**[rev. 3] Mudanças de escopo da Fase 1:** sem Redis (rate limit em memória, sessões no PostgreSQL); worker com outbox + pg-boss; PostGIS e coluna `location` saem da Fase 1 (entram com o marketplace); a tabela `appointments` com a constraint de exclusão entra já na Fase 1 para que o teste de concorrência proteja o invariante mais crítico desde o início.

---

## FASE 0 — Planejamento ✅
- Arquitetura, estrutura de pastas, autenticação, autorização, filas, armazenamento, backups, custos ([ARCHITECTURE.md](ARCHITECTURE.md))
- Modelo de dados, RLS e regras de agendamento ([DATABASE.md](DATABASE.md))
- Estratégia de segurança ([SECURITY.md](SECURITY.md))
- Decisões e pendências ([DECISIONS.md](DECISIONS.md))

**Aceite:** aprovação da revisão 2 e respostas às decisões bloqueantes da Fase 1 (🔴 em DECISIONS.md).

---

## FASE 1 — Fundação

### 1.1 Repositório e ferramentas
- `git init`, repositório GitHub, proteção da `main`
- pnpm workspaces, `tsconfig.base.json`, ESLint (com fronteiras de módulos), Prettier, `.gitignore`, `.env.example`
- `packages/shared` e `packages/api-client` (estrutura)
- `infra/docker/compose.dev.yml` (PostgreSQL) [rev. 3] e scripts de papéis de banco

### 1.2 API — base
- Fastify + TypeScript; `config/env.ts` com Zod; logger com redação; request-id; helmet, CORS, rate limit (memória) [rev. 3]; tratamento de erros padronizado; `/health` e `/ready`; OpenAPI (fora de produção)
- Drizzle: conexão, `withDbContext` (transação + contexto RLS), migrator, comandos `api`/`worker`/`migrate`
- Dockerfile multi-stage, imagem não-root

### 1.3 Banco — fundação
- Migrations: extensões, papéis e grants, schema `app` com funções de contexto, enums
- Tabelas: Better Auth (`users`, `sessions`, `accounts`, `verifications`, `two_factors`), `platform_admins`, `organizations`, `organization_members`, `barbers`, `customers`, `files`, `outbox_events`, `idempotency_keys`, `audit_logs`
- RLS habilitada e forçada nas tabelas de tenant; triggers (último owner, `organization_id` imutável)

### 1.4 Autenticação e autorização
- Better Auth: e-mail/senha com verificação, redefinição de senha, provedores sociais aprovados (P-16), 2FA, sessões no PostgreSQL, plugin Expo [rev. 3]
- Guards `requireSession`, `requireOrgMember`, `requirePlatformAdmin`; matriz de permissões inicial
- Endpoints: `/v1/me`, contextos do usuário, exclusão de conta; `create_organization` (organização + owner + trial, P-24/P-11)
- Bootstrap do primeiro SUPER_ADMIN por comando protegido

### 1.5 Filas e arquivos (infraestrutura)
- Worker pg-boss [rev. 3], relay do outbox, fila `notifications` com envio de e-mail (verificação/redefinição)
- Cliente R2 (emulador local conforme P-28), fluxo de upload pré-assinado para avatar e logo, job de limpeza

### 1.6 Mobile (Expo) — iOS, Android e web (ADR-034)
- Expo + Expo Router + TypeScript estrito; build web verificado no CI; EAS `development`
- Design system: tokens, tema, fontes, componentes base
- `api-client` + TanStack Query; cliente Better Auth com secure store; tratamento de erros
- Cadastro, login, verificação de e-mail, recuperação de senha, logout, perfil, exclusão de conta
- Seletor de contexto ativo (Zustand) e layouts por função

### 1.7 Admin (Next.js)
- Next.js + Tailwind; login via API; 2FA obrigatório; guard de SUPER_ADMIN; lista somente leitura de organizações

### 1.8 CI e backups (base)
- CI: lint, typecheck, unitários, serviço PostgreSQL, migrations do zero, integração, sincronia Drizzle, build de imagem, varredura de segredos e de vulnerabilidades
- `infra/backup`: dump lógico criptografado (age) → R2, teste de restauração no CI e semanal a partir do R2 ✅

### Critérios de aceitação
- [ ] Migrations aplicam do zero sem erro; `drizzle-kit generate` sem diferença pendente
- [ ] Teste de catálogo: toda tabela de tenant com RLS habilitada e forçada; `barber_app` sem `BYPASSRLS` e sem posse de tabelas
- [ ] Sem contexto RLS → zero linhas; contexto da org A não lê/escreve a org B (banco e API)
- [ ] Guards: `401`/`403`/`404` corretos por tabela de casos; admin nega usuário comum, sem 2FA e sessão antiga
- [ ] Último owner não pode ser removido; `organization_id` imutável
- [ ] Outbox: evento confirmado é entregue à fila exatamente uma vez; rollback não gera job [rev. 3]
- [ ] Concorrência: reservas simultâneas no mesmo barbeiro/horário → exatamente 1 sucesso [rev. 3, antecipado]
- [ ] Upload pré-assinado: tipo/tamanho inválido rejeitado; chave definida pelo servidor
- [ ] Rate limit ativo nas rotas de autenticação
- [ ] Usuário com múltiplos vínculos vê os contextos corretos no app
- [ ] Cadastro/login/logout/exclusão de conta em Android e iOS (development build)
- [ ] Backup de dev gerado, criptografado e restaurado com sucesso pelo workflow
- [ ] Nenhuma credencial de banco/Redis/R2 nos apps (verificado no CI)
- [ ] CI verde; README com setup local; PROGRESS atualizado

---

## FASE 2 — Gestão das barbearias
- Onboarding do estabelecimento: dados, endereço, localização (P-09), slug, logo/fotos (R2), fuso
- Convites (e-mail via fila), gestão de funcionários, perfis de barbeiros
- Serviços e barbeiro ↔ serviço
- Funcionamento, jornadas, exceções e bloqueios
- Configurações de agendamento e flags de permissão (P-19)
- Limites do plano (`max_barbers`) no serviço e no banco

**Encerrada em 2026-12-06** (entregas 1–4). Adiados com aprovação: logo/fotos (quando o R2 estiver configurado, P-28/P-30), localização no mapa (Fase 4, P-09), `max_barbers` (com os planos, P-11).

**Aceite:** testes de autorização por função e flag; isolamento das novas tabelas; sobreposição de faixas de horário rejeitada pelo banco; convite expira e é de uso único; MANAGER não executa operações exclusivas do OWNER; testes de formulários.

---

## FASE 3 — Agenda e agendamento pelo link (replanejada em 2026-12-06: ADR-030, ADR-040, ADR-043)
Antes do marketplace, a barbearia usa o produto com os próprios clientes (link próprio). Entregas:
1. **Agenda na gestão:** função pura de disponibilidade (funcionamento ∩ jornada − exceções − agendamentos, grade, antecedência, horizonte, fuso), agenda do dia por profissional, agendamento manual pela equipe, transições de status (confirmar, concluir, faltou, cancelar), busca de clientes
2. **App do cliente (`apps/cliente`, Expo: web + celular):** página da barbearia pelo link, serviço → profissional (ou qualquer) → horário → confirmação, conta por e-mail e senha (P-16; Google depois), "Meus horários" com cancelamento na janela (P-04), `Idempotency-Key`
3. **Publicar e divulgar:** publicação da página, link/QR para compartilhar, prévia do link (Open Graph por barbearia), e-mails de confirmação e cancelamento, aba Clientes na gestão, componentes visuais compartilhados entre os dois apps

**Aceite:**
- [ ] Concorrência: N requisições simultâneas para o mesmo barbeiro/horário → exatamente 1 sucesso, demais `409 SLOT_UNAVAILABLE`
- [ ] Sobreposições parciais rejeitadas; horários adjacentes aceitos; cancelamento libera o horário
- [ ] Transições válidas aceitas e inválidas rejeitadas por função (API e trigger)
- [ ] Disponibilidade respeita funcionamento, jornada, intervalos, exceções, antecedência, horizonte e fuso (inclusive horário de verão em fuso de teste)
- [ ] Preço/duração calculados no servidor; mesma `Idempotency-Key` não duplica
- [ ] Barbearia não publicada/suspensa não aparece nem recebe agendamento pelo link
- [ ] Origem registrada corretamente

---

## FASE 4 — Assinatura SaaS + avisos e lembretes [rev. 3, planejada em 2026-12-06]
Decisões: e-mail 24 h e 2 h antes, push no celular; cobrança por profissional (P-11); gateway Asaas (P-01). Entregas:
1. **Lembretes por e-mail** ao cliente, 24 h e 2 h antes (ADR-051)
2. **Push no celular:** cliente (lembrete, confirmação, cancelamento) e barbearia (agendamento novo, cancelado pelo cliente); tokens, envio pela fila, preferências. Precisa do projeto no EAS (conta Expo)
3. **Assinatura pelo Asaas:** valor base + por profissional ativo, fim do teste grátis, cobrança recorrente (cartão, boleto, Pix/Pix Automático), webhooks idempotentes, carência e bloqueio (P-12), tela "Assinatura" para o dono (venda pela web, fora do app iOS: P-03)

**Aceite:** lembrete único por agendamento e tipo, nada para cancelado/pendente; push com token inválido desativado; webhook com assinatura inválida rejeitado, reentrega sem efeito duplicado, eventos fora de ordem não regridem o estado; inadimplente perde o agendamento online conforme P-12 sem perda de dados; testes no sandbox do Asaas.

---

## Marketplace e lembretes (revisão 2, agora pós-lançamento: Fase 7)
- `/v1/public/organizations` (texto, distância PostGIS, avaliação, serviços), paginação por cursor; localização no mapa (P-09)
- App do cliente publicado nas lojas; deep links/universal links; perfis públicos de profissionais; imagens via CDN do R2
- Remarcação; jobs: expiração de pendentes, lembretes, reconciliação

**Aceite:** organizações suspensas/não publicadas/sem assinatura nunca aparecem (API e RLS de escopo `public`); respostas sem campos privados (testes de schema); busca geográfica usa índice (EXPLAIN); rate limit nas rotas públicas; lembrete substituído na remarcação e removido no cancelamento; reconciliação recria jobs a partir do estado dos agendamentos.

---

## FASE 5 — Gestão do dono: aba Financeiro [rev. 4, planejada em 2026-12-06, antes do lançamento]
A assinatura SaaS saiu desta fase (feita na Fase 4, ADR-053). Pagamento online do cliente pelo app segue para depois do lançamento (P-02). Entregas, nesta ordem:
1. **Caixa:** receber o atendimento (forma de pagamento, desconto, gorjeta), estorno com motivo, caixa do dia e fechamento com o dinheiro contado (ADR-054) ✅
2. **Faturamento e relatórios:** por período, profissional, serviço e forma de pagamento; ticket médio; comparação com o período anterior
3. **Comissões:** percentual por profissional (e por serviço, se preciso), fechamento por período e o que pagar a cada um (P-33)
4. **Despesas e lucro:** despesas por categoria, recorrentes, resultado do mês
5. **Pacotes e clube:** pacotes de serviços pré-pagos e plano mensal do cliente, com saldo e uso na agenda
6. **Fidelidade:** pontos ou "a cada N cortes, um grátis"

Pedido em 2026-12-06 ("faça todos"), entregas da agenda e do relacionamento, nesta ordem, antes das entregas 2–6 acima:
- A. **Visão da semana e intervalo de almoço** ✅
- B. **Remarcar e encaixe** (encaixe fora do expediente/almoço/bloqueio, nunca sobre outro cliente: `appointments_no_overlap`)
- C. **Controle de faltas:** contador por cliente, aviso ao agendar, bloqueio opcional do agendamento online (P-35)
- D. **WhatsApp:** mensagens prontas que abrem a conversa (confirmar amanhã, lembrete, chamar de volta); API oficial depois (P-34)
- E. **Clientes sumidos e aniversariantes** (data de nascimento no cadastro)
- F. **Avaliação depois do atendimento**, nota por profissional (P-36)
- G. **Painel do início com números:** faturamento do dia e do mês, meta, ocupação, ticket médio, ranking

**Aceite:** valores em centavos inteiros e conferidos contra dados de teste; nenhum recebimento duplicado; estorno não apaga o registro; barbeiro não vê o financeiro da barbearia; isolamento entre barbearias em todas as tabelas novas.

---

## FASE 6 — Complementos
- Push (tokens, envio pela fila, lembretes, preferências) e central de notificações
- Avaliações com moderação
- Admin: indicadores globais, histórico de operações, suporte, painel de filas com falhas e reprocessamento
- Melhorias de UX

**Aceite:** envio assíncrono não bloqueia operações; tokens inválidos desativados; falhas de job visíveis e reprocessáveis; avaliação só após atendimento concluído e uma por agendamento; relatórios conferidos contra dados de teste.

---

## FASE 7 — Produção
- Infraestrutura de produção na VPS (ADR-029): Docker Compose, Caddy/TLS, PostgreSQL sem porta pública, WAL-G → R2, domínios
- Backups de produção, retenção e imutabilidade no R2; **simulação completa de desastre** (restauração para um ponto no tempo e de dump em servidor novo) com tempo medido contra RPO/RTO (P-29)
- Runbooks: restauração, rollback de deploy e de migration, rotação de segredos, incidentes
- Revisão de segurança (autorização, RLS, uploads, webhooks, dependências, imagem) e de performance (índices, consultas lentas, pool de conexões, filas)
- Monitoramento e alertas (P-25); E2E (Playwright; Maestro, P-26)
- Política de privacidade, termos, assets e textos das lojas, contas de teste; builds EAS de produção; publicação

**Aceite:** checklist de segurança completo; todos os testes verdes; simulação de desastre dentro do RPO/RTO; alertas testados; app aprovado nas duas lojas.
