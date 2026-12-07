# PROGRESS

**Última atualização:** 2026-12-06
**Fase atual:** FASE 5 — Gestão do dono (aba Financeiro) — entrega 1 (caixa) concluída. Fase 4 com entregas concluídas, aguardando a configuração do Asaas (sandbox) para encerrar.

## Histórico

| Data | Evento |
|---|---|
| 2026-12-07 | Entrega C: controle de faltas — contador na agenda, ao agendar e nos clientes; bloqueio opcional do agendamento online (P-35) e "liberar" na ficha. Corrigido erro 500 em agendamento pelo app quando um erro de regra acontecia dentro da gravação |
| 2026-12-06 | Fase 5 (gestão do dono, antes do lançamento) planejada: caixa, faturamento e relatórios, comissões, despesas, pacotes/clube, fidelidade. Entrega 1: caixa — receber no detalhe do agendamento (forma, desconto, gorjeta), estorno com motivo, aba Financeiro com o caixa do dia e fechamento (ADR-054) |
| 2026-12-04 | Fase 0, revisão 1: arquitetura baseada em Supabase |
| 2026-12-05 | Fase 0, revisão 3: sem Redis (ADR-028), VPS única (ADR-029), SaaS + link próprio antes do marketplace e pagamento presencial no lançamento (ADR-030). Decisões bloqueantes aprovadas. **Fase 0 encerrada** |
| 2026-12-05 | Fase 1, entrega 1: monorepo, API, banco com RLS, trava de agenda, autenticação e testes |
| 2026-12-06 | Fase 1 encerrada; Fase 2 aprovada |
| 2026-12-06 | Fase 2 encerrada (adiados: logo/fotos, mapa, limite por plano); Fase 3 replanejada: agenda + app do cliente em Expo (ADR-043) |
| 2026-12-06 | Fase 4, entrega 3: assinatura pelo Asaas — base + por profissional, assinar com CPF/CNPJ, webhook idempotente, carência de 7 dias, painel só leitura sem assinatura (ADR-053) |
| 2026-12-06 | Fase 4, entrega 2: push no celular — cliente (confirmação, cancelamento, lembretes) e barbearia (agendamento novo, pedido, cancelamento); aparelhos por conta (ADR-052) |
| 2026-12-06 | Fase 4 aprovada (assinatura + avisos). Entrega 1: lembretes por e-mail 24 h e 2 h antes (ADR-051). Cobrança por profissional e Asaas aprovados |
| 2026-12-06 | Fase 3, entrega 3c: aba Clientes na gestão — busca, ficha com observações e histórico, cadastro e edição; barbeiro vê só quem atendeu (ADR-050). Conta única entre os apps aprovada (P-32) |
| 2026-12-06 | E-mail confirmado obrigatório de verdade: fora dos testes a API ignora REQUIRE_EMAIL_VERIFICATION=false, recusa sessões de contas sem confirmação (403 EMAIL_NOT_VERIFIED) e os dois apps encerram essas sessões |
| 2026-12-06 | Gestão no computador: agenda em grade (um profissional por coluna, horas nas linhas, linha de agora, fora do expediente escurecido, clique no livre agenda naquele horário) com detalhe no painel ao lado; botões e campos mais compactos em tela larga |
| 2026-12-06 | Agendamento do cliente em passos (celular e computador): 1. profissional → 2. serviço → 3. dia e horário → 4. confirmar; horários por período, resumo com "Trocar"; no computador, resumo fixo à direita |
| 2026-12-06 | Assistente de configuração do dono: depois de criar a barbearia, 5 passos em tela cheia (endereço e localização, serviços, quem atende, horários, publicar), retomável pelo início |
| 2026-12-06 | Fase 3, entrega 3b: e-mails ao cliente (pedido recebido, confirmado, cancelado) e QR code do link para imprimir (ADR-049) |
| 2026-12-06 | Fase 3, entrega 3a: publicar a página pelo app (checklist do que falta) e link compartilhado com prévia no WhatsApp (ADR-048) |
| 2026-12-06 | App do cliente com abas: barbearias perto de você com seletor de raio em km, sem precisar do link; dono marca a localização pelo GPS (ADR-047) |
| 2026-12-06 | Foto dos profissionais e campos acima do teclado no celular (ADR-046) |
| 2026-12-06 | Fase 3, entrega 2b: app do cliente (`apps/cliente`, Expo web + celular) e pacote visual `@barber/ui` |
| 2026-12-06 | Fase 3, entrega 2a: API do agendamento pelo cliente — página pública, horários, agendar com idempotência, meus horários, cancelamento (ADR-045) |
| 2026-12-06 | Fase 3, entrega 1: agenda na gestão — horários livres, agendamento manual, status (ADR-044) |
| 2026-12-06 | Fase 2, entrega 4: horários — funcionamento, jornadas, folgas e bloqueios (ADR-042) |
| 2026-12-06 | Desenvolvimento no celular: o app acha a API sozinho pelo IP do computador; fora de produção a API aceita origens da rede local |
| 2026-12-06 | App atual passa a ser só de gestão; cliente agenda pela web e terá app próprio depois (ADR-040). Novo visual "Cadeira" com abas (ADR-041) |
| 2026-12-06 | Fase 2, entrega 3: equipe — convites por e-mail, profissionais sem app, serviços de cada profissional, funções (ADR-039) |
| 2026-12-06 | Reservas em fila por barbeiro: corrige impasses entre reservas simultâneas (ADR-038) |
| 2026-12-06 | Tema escuro 60-30-10 no app, no painel admin e nos e-mails (ADR-037) |
| 2026-12-06 | Fase 2, entrega 2: serviços (cadastro, edição, desativação, ordem) |
| 2026-12-06 | Busca automática de endereço por CEP (ADR-036) |
| 2026-12-06 | Fase 2, entrega 1: dados, regras de agendamento e permissões da barbearia; CORS para PATCH/DELETE |
| 2026-12-05 | Fase 1, entrega 4: CI em Windows, painel admin com 2FA, backups criptografados com teste de restauração |
| 2026-12-05 | Gestão da barbearia no app Expo, também no navegador; site de vendas adiado (ADR-034) |
| 2026-12-05 | Fase 1, entrega 3: app Expo (iOS/Android/web), autenticação, seletor de contexto, cadastro de barbearia, conta |
| 2026-12-05 | Fase 1, entrega 2: worker (pg-boss + outbox), e-mails via Resend, exclusão de conta, bootstrap de admin, ESLint, Dockerfile |
| 2026-12-05 | Fase 0, revisão 2: Supabase substituído por backend próprio (Fastify, PostgreSQL, Drizzle, Better Auth, Redis, BullMQ, R2, Docker) — ADR-018. Requisitos funcionais, regras e perfis inalterados ([PRODUCT.md](PRODUCT.md) sem mudanças) |

## Concluído

### Entrega C — Controle de faltas (P-35)
- [x] Banco: `organizations.no_show_block_threshold` (0 = desligado) e `customers.no_show_forgiven_at` (migration)
- [x] API: faltas na agenda, na busca ao agendar, na lista e na ficha; bloqueio no agendamento pelo app/link (`403 BOOKING_BLOCKED`), também por telefone; liberar (`POST /customers/:id/forgive-no-shows`, auditado)
- [x] Gestão: "Já faltou N vezes" no agendamento e ao escolher o cliente; selo na lista; bloqueio e "Liberar agendamento online" na ficha; opção em Dados e regras
- [x] App do cliente: mensagem para falar direto com a barbearia
- [x] Testes: `no-shows.test.ts` (7); e2e web

### Fase 5, entrega 1 — Caixa (ADR-054)
- [x] Banco: `payments` (forma, bruto, desconto, valor, gorjeta, estorno) e `cash_closings`, com RLS forçada e um recebimento válido por agendamento
- [x] API: receber (conclui o confirmado já iniciado), estornar, caixa do dia, fechar o caixa; agenda devolve o recebimento e se dá para receber
- [x] Gestão: "Receber" no detalhe do agendamento; aba Financeiro com o caixa do dia (totais, por forma, a receber, recebimentos, fechamento)
- [x] Testes: `cash.test.ts` (regras, permissões, totais, estorno, fechamento, isolamento) e catálogo de RLS; e2e web com receber e fechar o caixa

### Foto dos profissionais e teclado (pedido antes da entrega 3)
- [x] Foto do profissional: escolher, recortar quadrada e reduzir no app; trocar e remover; o próprio profissional troca a dele ("Mais → Minha foto")
- [x] Foto na equipe, na agenda, nos horários e na página de agendamento do cliente (iniciais quando não há foto)
- [x] API confere o tipo real da imagem e o tamanho; imagem pública por id aleatório com cache longo
- [x] Celular: ao tocar num campo, a tela rola para ele ficar acima do teclado (os dois apps)
- [x] E2E envia uma foto de verdade e confere que ela carrega no app de gestão e no do cliente

### Fase 3 — entrega 2b (app do cliente)
- [x] `packages/ui` (`@barber/ui`): tema e componentes compartilhados pelos dois apps
- [x] `apps/cliente` (Expo, web + celular): página da barbearia `/b/<slug>` (serviços, qualquer profissional ou um específico, dia, horários livres), confirmação com WhatsApp e observação, conta por e-mail e senha com retorno ao agendamento depois de confirmar o e-mail, tela de sucesso, "Meus horários" com cancelamento no prazo
- [x] E2E com dois navegadores: o cliente agenda pelo link, a barbearia vê e confirma, o cliente vê "Confirmado" e cancela
- [ ] Reduzir o JS da primeira abertura (~497 KB compactado; meta 350 KB)

### Fase 3 — entrega 2a (API do agendamento pelo cliente)
- [x] Página pública da barbearia (só publicada e com assinatura válida): serviços, quem atende, horário de funcionamento, regras
- [x] Horários livres para o cliente com antecedência e horizonte; "qualquer profissional" com quem pode atender em cada horário
- [x] Agendar: sessão, e-mail confirmado, `Idempotency-Key`; distribui para o menos ocupado e tenta o próximo em caso de corrida; cliente ligado à conta; confirmado/aguardando conforme a barbearia
- [x] "Meus horários" (só os próprios) e cancelamento dentro do prazo
- [x] Ocupação pública sem dados de clientes (`app.public_busy`); tabela `booking_idempotency` com RLS
- [x] Banco desatualizado vira mensagem clara (`pnpm db:migrate`) e as telas da gestão mostram "Tentar de novo"

### Fase 3 — entrega 1 (agenda na gestão)
- [x] Motor de horários livres como função pura, com fuso e horário de verão (15 testes unitários, inclui Nova York e o horário de verão brasileiro de 2018)
- [x] `appointment_services` com preço/duração do momento; RLS forçada, cliente lê os serviços dos próprios agendamentos
- [x] API: agenda do dia por profissional (trabalho, trechos livres, folga do dia, atendimentos), horários livres por serviços, agendamento manual com cliente novo ou existente, mudança de status com permissões, busca de clientes
- [x] Concorrência: 8 pedidos no mesmo horário → 1 sucesso e 7 × `409 SLOT_UNAVAILABLE`; horário que só encosta passa; cancelar libera
- [x] App: aba Agenda (semana, dia, filtro por profissional, trechos livres tocáveis), detalhe com WhatsApp/ligar e ações, novo agendamento (serviços → quem faz → dia → horário → cliente); "Hoje" com o próximo atendimento, atendimentos e previsto do dia
- [x] E2E: agendar, cancelar, reagendar pelo trecho livre com cliente que já veio

### Fase 2 — entrega 4 (horários)
- [x] Banco: `business_hours`, `barber_availability`, `availability_exceptions` com RLS forçada, FKs compostas, passo de 5 min e **faixas sobrepostas recusadas pelo próprio banco** (aceite da fase)
- [x] API: consultar horários (toda a equipe), gravar funcionamento, jornada própria do profissional (dentro do funcionamento) ou "segue a barbearia", folgas/fechamentos/bloqueios convertidos no fuso da barbearia; auditoria
- [x] Permissões: dono e gerente tudo; barbeiro só o próprio, conforme "ajustam o próprio horário" e "bloqueiam horários" (P-19)
- [x] App: Mais → Horários (Barbearia / Profissionais / Folgas), editor da semana com várias faixas por dia, "copiar para os dias abertos", sugestão inicial seg–sáb 9h–19h; passo "Horários" ativo em "Hoje"
- [x] E2E: funcionamento com almoço, sobreposição avisada, jornada com folga na segunda e recusa fora do funcionamento, fechamento de Natal, bloqueio de um profissional e remoção

### Reformulação do app de gestão (antes da entrega 4)
- [x] Decisões: um app para a gestão e outro (futuro) para o cliente (ADR-040); direção visual B "Cadeira" escolhida entre duas desenhadas (ADR-041)
- [x] Abas da barbearia: Hoje · Agenda · Clientes · Equipe · Mais (barbeiro sem Clientes/Equipe); pílula flutuante no celular, menu lateral no computador
- [x] O app abre direto na última barbearia usada; troca de barbearia pelo topo ou por "Mais"; área "Agendar um horário" removida do app de gestão
- [x] "Hoje": passo a passo para deixar a barbearia pronta e números reais do cadastro (a agenda entra na Fase 3); Agenda e Clientes como "em breve"
- [x] Serviços em cartões com modo "Ordenar" e botão flutuante; Equipe em Profissionais / Acesso / Convites; Serviços, Dados e regras e Conta em "Mais"
- [x] Títulos em Space Grotesk (`expo-font`, `@expo-google-fonts/space-grotesk`) e ícones próprios em `react-native-svg`
- [x] E2E atualizado para a nova navegação (abas, "Mais", troca de barbearia, celular e computador)

### Fase 2 — entrega 3 (equipe)
- [x] Banco: `barber_services` (serviços de cada profissional) e `organization_invitations`, ambas com RLS forçada, FKs compostas e testes de isolamento
- [x] Convite por e-mail (gerente ou barbeiro): 7 dias, uso único, só o hash do token no banco, e-mail `team_invite` pelo outbox; cancelar convite
- [x] Aceite pelo link `/convite`: abre com ou sem login (sem login, guarda o convite e retoma depois de entrar/criar conta e confirmar o e-mail); exige o mesmo e-mail, confirmado
- [x] Profissional sem app (P-13) e convite que liga a conta a esse perfil; "Eu também atendo" para dono e gerente
- [x] Serviços de cada profissional; editar, desativar e "aceita agendamento pelo app"
- [x] Funções e acesso: promover/rebaixar gerente, desativar e reativar; gerente cuida só de barbeiros e só com a permissão ligada (ADR-039)
- [x] E2E com duas pessoas: dono convida, convidado cria conta em outro navegador, confirma o e-mail, aceita e entra no painel; link não serve duas vezes
- [x] Nova variável `APP_PUBLIC_URL` (endereço do app no navegador, usado nos links de convite)

### Fase 2 — entrega 2 (serviços)
- [x] API `GET/POST /v1/orgs/:orgId/services`, `PATCH .../services/:id`, `PUT .../services/order`; proprietário e gerente gerenciam (PRODUCT §4), barbeiro só consulta
- [x] Nome único entre os serviços ativos (sem diferenciar maiúsculas), limites no banco (8 h, intervalo de 2 h em passos de 5, R$ 10.000), até 100 serviços por barbearia; desativar em vez de apagar
- [x] Intervalo depois do atendimento por serviço (P-08 aprovado como recomendado: opcional, padrão 0)
- [x] App: lista com ordem (setas), desativados sob demanda, formulário com preço em reais e durações comuns
- [x] Auditoria: criar, editar, ativar/desativar, reordenar

### Fase 2 — entrega 1 (dados e regras da barbearia)
- [x] `GET /v1/orgs/:orgId` com dados completos, regras de agendamento, permissões e a função de quem pede
- [x] `PATCH /v1/orgs/:orgId` só para OWNER: dados, endereço, fuso, endereço do link, regras de agendamento, permissões da equipe (P-19); campos desconhecidos recusados; auditoria com os nomes dos campos alterados
- [x] App: tela "Dados e regras" (celular e computador, duas colunas no largo), somente leitura para gerente e barbeiro; componentes `Section`, `ToggleRow`, `ChoiceChips`, `SelectField`
- [x] Correção: CORS liberava só GET/HEAD/POST; salvar (PATCH) e excluir conta (DELETE) pelo navegador estavam bloqueados
- [x] Acessibilidade na web: componentes usam `role`/`aria-*` (o React Native Web ignora `accessibilityState`)
- [x] Busca de endereço por CEP (ADR-036): ViaCEP com reserva na BrasilAPI, cache, limite por minuto; o app preenche rua, bairro, cidade e UF ao completar o CEP

### Fase 1 — entrega 4 (admin, backups, Windows)
- [x] CI também em Windows (PowerShell, caminhos, fim de linha); testes criam papéis e banco em TypeScript, sem `psql`/`bash`
- [x] Painel admin (`apps/admin`): Next.js 16 em export estático; entrar, código 2FA, ativação do 2FA com QR e códigos de recuperação, lista de barbearias
- [x] ADR-035: SUPER_ADMIN sem login social (o 2FA do Better Auth só vale para login com senha)
- [x] Backups (`infra/backup`): papel `barber_backup` (só leitura, ignora RLS), `backup.sh` (`pg_dump` → `age` → R2 ou pasta), `restore.sh` (checksum, banco vazio, transação única, conferência), imagem Docker
- [x] Teste de backup no CI a cada PR (criptografia, mesmas linhas em todas as tabelas, RLS e donos restaurados, arquivo corrompido e chave errada recusados) e teste semanal a partir do R2 (com alerta se o backup tiver mais de 26 h)

### Fase 1 — entrega 3 (app Expo, celular e navegador)
- [x] `apps/mobile`: Expo SDK 58, Expo Router (rotas protegidas com `Stack.Protected`), TypeScript estrito, versão web (ADR-034)
- [x] Design system base: tokens (papel, tinta, latão), tipografia, `Button`, `TextField`, `Card`, `Banner`, `Screen` com layout estreito/largo
- [x] Better Auth no app: sessão no SecureStore (celular) e cookie httpOnly (navegador); plugin `expo()` na API
- [x] Telas: entrar, criar conta, confirmar e-mail (reenviar), esqueci a senha, nova senha, seletor de contexto, cadastrar barbearia (endereço gerado do nome), painel da barbearia (casca), área do cliente (casca), minha conta (sair, excluir conta)
- [x] Teste ponta a ponta da versão web num Chrome real (`e2e/web-flow.mts`), também no CI, com capturas de tela

### Fase 1 — entrega 2 (worker e e-mail)
- [x] Worker pg-boss (ADR-028/032): relay do outbox atômico (job criado na mesma transação), filas `email` e `maintenance`, manutenção diária (outbox > 30 dias, sessões e verificações vencidas)
- [x] E-mails transacionais em pt-BR via Resend (ADR-031): verificação de e-mail (obrigatória para login) e redefinição de senha (link de 1 h, revoga sessões); idempotência por evento; modo log em dev
- [x] Exclusão de conta `DELETE /v1/me` (P-31): login recente, bloqueio para único proprietário, anonimização numa função do banco
- [x] Bootstrap de SUPER_ADMIN: `admin:grant <email>` com o papel migrator, auditado
- [x] ESLint com `no-explicit-any` e fronteiras entre módulos
- [x] Dockerfile multi-stage não-root (api/worker/migrate na mesma imagem, ADR-033); CI monta a imagem e prova que API e worker sobem

### Fase 1 — entrega 1 (backend e banco)
- [x] Monorepo pnpm (`apps/api`, `packages/shared`), TypeScript estrito, `.env.example`
- [x] Compose de desenvolvimento (PostgreSQL com papéis) e script idempotente de papéis
- [x] Migrations: extensões; tabelas Better Auth, `platform_admins`, `organizations`, `organization_members`, `barbers`, `services`, `customers`, `appointments`, `subscriptions` (trial), `outbox_events`, `audit_logs`
- [x] Papéis `barber_migrator` / `barber_app` (NOBYPASSRLS) / `barber_worker` / `barber_definer`; grants mínimos, sem DELETE em tabelas de negócio
- [x] RLS habilitada e forçada em todas as tabelas de tenant; escopos `tenant`, `self`, `customer`, `public`, `admin`; falha fechada sem contexto
- [x] Trava de horário duplicado (`appointments_no_overlap`, btree_gist) → `409 SLOT_UNAVAILABLE`
- [x] Triggers: `organization_id` imutável, último owner, transições de status, fuso IANA válido
- [x] API Fastify: env validado, erros padronizados com `requestId`, helmet, CORS, rate limit em memória, `/health`, `/ready`
- [x] Better Auth (e-mail/senha, Google/Apple configuráveis por env, 2FA), sessões no PostgreSQL, rate limit nas rotas de login
- [x] Guards `requireSession`, `requireOrgMember` (404 para quem não é membro), `requirePlatformAdmin` (2FA + sessão < 12 h)
- [x] Endpoints: `POST /v1/organizations` (org + owner + trial 14 dias + outbox + auditoria), `GET /v1/orgs/:orgId`, `GET /v1/me`, `GET /v1/me/contexts`, `GET /v1/admin/organizations`
- [x] CI (GitHub Actions): typecheck, sincronia Drizzle, testes com PostgreSQL real, varredura de credenciais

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

Restante da Fase 1:
- Uploads no R2 (avatar/logo) passam para a Fase 2, junto do onboarding da barbearia que os usa.

## Testes realizados

265 testes automatizados da API (Vitest, PostgreSQL 16 real, banco recriado do zero a cada execução):

| Arquivo | Cobre |
|---|---|
| `apps/api/test/db.rls.test.ts` | catálogo RLS; papéis sem BYPASSRLS; zero linhas sem contexto; org A × org B (leitura, escrita, update, FK composta); escopos self/customer/public; último owner; `organization_id` imutável; transições; fuso |
| `apps/api/test/appointments.concurrency.test.ts` | 30 reservas simultâneas → 1 sucesso e 29 `SLOT_UNAVAILABLE`; sobreposição parcial; adjacência; buffer; outro barbeiro; cancelamento libera |
| `apps/api/test/worker.test.ts` | permissões (app só insere no outbox; worker sem DDL); 1 evento → 1 job; rollback não gera job; 3 relays em paralelo sem duplicar; tipo desconhecido adiado; e-mail com idempotência, escape de HTML, erros permanentes × temporários; ponta a ponta; manutenção |
| `apps/api/test/account.test.ts` | verificação de e-mail obrigatória; redefinição sem revelar se o e-mail existe; exclusão de conta (login recente, único proprietário, anonimização completa); bootstrap de admin |
| `apps/api/test/resend.test.ts` | chamada ao Resend (cabeçalhos, corpo), classificação de erros, validação da config do worker |
| `apps/api/test/services.test.ts` | cadastro com padrões e posição; gerente cria, barbeiro só lê; nome repetido; 7 casos de validação; limites também no banco; edição auditada; desativar/reativar com nome ocupado; reordenação completa; isolamento (outra barbearia não lê, não edita nem reordena); reais ↔ centavos |
| `apps/api/test/staff.test.ts` | profissional sem app com serviços; "eu também atendo" uma vez; troca de serviços (e recusa de serviço de outra barbearia); edição auditada; barbeiro sem acesso; gerente com e sem `managers_can_manage_staff` (nunca mexe em gerentes nem no dono); dono promove/rebaixa/desativa e o perfil sai da agenda; convite com hash, e-mail e link; aceite exige e-mail confirmado e igual; uso único; vencido (410) e reenvio; revogar; já membro; isolamento entre barbearias |
| `apps/api/test/booking.test.ts` | não publicada/sem assinatura → 404; página sem dados privados; quem aceita online; "qualquer profissional"; quem faz o serviço; antecedência e horizonte; sessão, Idempotency-Key e e-mail confirmado; agendamento com preço do servidor, cliente ligado e auditoria; mesma chave em sequência e simultânea; 6 clientes × 2 profissionais → 2 sucessos; almoço/ocupado 409; confirmação manual; meus horários só os próprios; cancelar no prazo libera e fora do prazo 409; `public_busy` só intervalos e só publicada |
| `apps/api/test/database-outdated.test.ts` | tabela ausente → 503 `DATABASE_OUTDATED` com a instrução de migrar |
| `apps/api/test/slots.test.ts` | fuso (UTC−3, horário de verão em Nova York e no Brasil de 2018), interseção/subtração, grade alinhada ao relógio, ocupação com intervalo, jornada ∩ funcionamento, folgas, antecedência e horizonte |
| `apps/api/test/agenda.test.ts` | horários livres (grade, sequência de serviços, quem faz o serviço, jornada e folga); agendamento manual com snapshot e auditoria; sobreposição 409 e adjacente ok; concorrência 1 de 8; fora do horário/passado 400; cliente existente e de outra barbearia; preço do momento; validações; status (antes do início, cancelar libera, cancelado não volta); barbeiro só o próprio; gerente; busca; isolamento |
| `apps/api/test/schedule.test.ts` | funcionamento com almoço e leitura ordenada; 5 casos de recusa sem perder o salvo; 24:00 e faixas que encostam; jornada dentro/fora do funcionamento e "segue a barbearia"; gerente altera tudo; barbeiro só o próprio, por opção (horário, folga, bloqueio), nunca a barbearia nem colegas; fechamento de dias inteiros e bloqueio convertidos no fuso (UTC−3); lista só futuras; 5 validações; auditoria; isolamento |
| `apps/api/test/dev-origins.test.ts` | origens da rede local aceitas só fora de produção (CORS e Better Auth) |
| `apps/api/test/cep.test.ts` | provedor principal, reserva quando cai ou não conhece o CEP, inexistente, os dois fora do ar (sem cache do erro), resposta inesperada, cache de 24 h, login obrigatório, 400/404/503, limite de 30/min |
| `apps/api/test/organization-settings.test.ts` | leitura por função; edição pelo dono (normalização de CEP e vazios); auditoria sem valores; troca de endereço do link; 10 casos de validação; gerente/barbeiro 403; outra barbearia 404 |
| `apps/api/test/api.test.ts` | cadastro/sessão; hash de senha; criação de barbearia com trial/outbox/auditoria; slug duplicado/reservado; 401/404 entre barbearias; vínculo desativado; contextos; guard de admin (sem 2FA, sessão antiga); rate limit de login |

## Riscos técnicos

| # | Risco | Impacto | Mitigação |
|---|---|---|---|
| R1 | Reservas duplicadas sob concorrência | Alto | Constraint de exclusão (ADR-005) + teste de concorrência obrigatório |
| R2 | Vazamento entre barbearias por filtro esquecido na API | Crítico | RLS forçada como segunda camada (ADR-021), FKs compostas, testes de isolamento na API e no banco |
| R3 | Consulta feita fora de `withDbContext` ou com o papel errado | Alto | Falha fechada (zero linhas), repositórios recebem contexto obrigatório, lint/revisão, teste de catálogo de papéis |
| R4 | Responsabilidade própria pela autenticação (antes do Supabase) | Alto | Better Auth mantido atualizado, rate limit, verificação de e-mail, 2FA para admin, testes de fluxo |
| R5 | Perda de dados / backup que não restaura | Crítico | PITR + dump criptografado no R2 + teste de restauração semanal automatizado + simulação de desastre na Fase 7 |
| R6 | Jobs perdidos ou executados antes do commit | Alto | Outbox transacional no mesmo PostgreSQL da fila (pg-boss), handlers idempotentes, reconciliação |
| R7 | ~~Redis indisponível~~ | — | Eliminado: sem Redis (ADR-028) |
| R8 | Bugs de fuso horário/DST (cálculo agora em TypeScript) | Alto | Função pura com testes de fuso e DST; datas sempre com offset |
| R9 | Esgotamento de conexões PostgreSQL (uma transação por requisição) | Médio | Pool dimensionado por processo, pooler em modo transação, timeouts de transação |
| R10 | Webhooks duplicados, fora de ordem ou forjados | Alto | Assinatura sobre corpo bruto, eventos únicos, estados que só avançam, consulta ao gateway |
| R11 | Uploads abusivos ou maliciosos | Médio | Chave definida pelo servidor, URL curta com tamanho/tipo assinados, verificação pós-upload, limpeza |
| R12 | Divergência entre schema Drizzle e migrations customizadas | Médio | CI aplica migrations do zero e verifica sincronia; recursos SQL documentados no schema |
| R13 | Carga operacional para equipe pequena (deploy, banco, filas, alertas) | Alto | Sem Redis, um único monólito, imagens prontas no GHCR, runbooks, alertas mínimos desde o início |
| R19 | VPS única (KVM 1: 1 vCPU, 4 GB) é ponto único de falha e tem pouca memória | Médio | Backup contínuo fora da VPS (WAL-G → R2) com restauração testada; limites de memória por container; gatilhos de upgrade (ADR-029) |
| R14 | Modelo de recebimento de pagamentos (intermediação financeira) | Alto (regulatório) | Subcontas/split no gateway (P-02); validação jurídica/contábil |
| R15 | Assinatura vendida no app iOS | Alto (rejeição) | Venda fora do app (P-03) |
| R16 | Monorepo pnpm + Metro/Expo | Médio | `node-linker=hoisted`, validação no início da Fase 1 |
| R17 | LGPD e exigências das lojas | Médio | Exclusão de conta na Fase 1, minimização, logs com redação, backups com retenção definida |
| R18 | Cookies/CORS entre domínios do admin e da API | Médio | API no mesmo site (subdomínio ou rewrite), P-15 definido cedo |

Custos financeiros e operacionais: [ARCHITECTURE.md §16](ARCHITECTURE.md#16-custos-operacionais).

## Problemas conhecidos

- ~~Teste de concorrência intermitente~~ **resolvido (ADR-038):** causa confirmada no CI (impasses entre inserções simultâneas na constraint de exclusão); reservas agora entram em fila por barbeiro.

- Login com Google/Apple ainda sem botão no app (servidor pronto; falta criar as credenciais nos consoles do Google e da Apple).
- Identificador do app (`pro.clashdata.barber`) e nome "Barber" são provisórios (P-10); as cores já estão definidas (ADR-037).
- Tela de cadastro de barbearia carrega ~550 KB por causa do zod no navegador; otimizar na Fase 2.
- Testado no navegador (Chrome); no celular, falta rodar num aparelho (Expo Go / development build).
- PITR (WAL-G) e o agendamento diário do backup entram com a produção na VPS; o envio ao R2 ainda não foi testado com um bucket real.
- Ambientes já existentes precisam rodar de novo `01-roles.sh` para ganhar o papel `barber_backup` (idempotente).
- Envio real pelo Resend depende do domínio `clashdata.pro` verificado e da API key no `.env.worker` (testes usam um Resend simulado).
- `subscriptions.plan_price_id` ainda sem FK: `plans`/`plan_prices` entram na fase de assinatura.

## Próximas tarefas

1. Revisão e merge do PR da Fase 3, entrega 1 (agenda).
2. Revisão e merge dos PRs da entrega 2 (2a API, 2b app do cliente).
3. Fase 3, entrega 3: publicar a página, prévia do link, e-mails de confirmação/cancelamento, aba Clientes.
4. Responsável pelo produto: configurar o "Entrar com Google" (OAuth) quando quiser a opção C.
4. Responsável pelo produto, quando puder: R2 + chave `age` (infra/backup/README.md) e Resend com `clashdata.pro`.
