# ARCHITECTURE

> Revisão 2 (Fase 0): backend próprio em **monólito modular Fastify** substitui o Supabase (ADR-018).
> Revisão 3: **sem Redis** — fila e tarefas agendadas no PostgreSQL com pg-boss (ADR-028); produção numa **VPS única** com Docker Compose (ADR-029); marketplace depois do lançamento (ADR-030).
> Objetivo: arquitetura simples o suficiente para um produto em início, sem atalhos que custem caro depois (segurança, integridade de agenda, multi-tenancy, recuperação de dados).

## 1. Visão geral

```mermaid
flowchart LR
  subgraph Clientes
    M[App mobile<br/>Expo / RN]
    W[Web pública<br/>Next.js]
    MW[App no navegador<br/>Expo web: gestão]
    A[Painel admin<br/>Next.js]
  end

  subgraph Backend["Backend (mesma imagem Docker)"]
    API[API Fastify<br/>módulos + Better Auth]
    WK[Worker<br/>pg-boss]
  end

  PG[(PostgreSQL<br/>btree_gist, RLS,<br/>filas pg-boss)]
  R2[(Cloudflare R2<br/>arquivos e backups)]
  GW[Gateway de pagamento]
  EXPO[Expo Push]
  MAIL[Provedor de e-mail]

  M & MW & W & A -- HTTPS /v1 --> API
  M & W -- upload/download<br/>URL pré-assinada / CDN --> R2
  API --> PG
  API -- pré-assina URLs --> R2
  WK --> PG
  WK --> EXPO & MAIL & GW
  GW -- webhook --> API
```

Princípios:

1. **Toda comunicação com o banco passa pela API.** Apps nunca têm credenciais de banco ou R2. Os arquivos são a única exceção ao "tudo pela API": o upload/download vai direto ao R2, mas apenas com URLs pré-assinadas emitidas pela API após autorização (§6).
2. **Monólito modular, dois processos:** `api` (HTTP) e `worker` (pg-boss) são o mesmo código e a mesma imagem Docker, iniciados com comandos diferentes. Sem microserviços.
3. **O PostgreSQL é a fonte da verdade e a última barreira:** constraints (sobreposição de agenda, FKs compostas entre tenants, checks), trigger de transição de estado e RLS como defesa adicional. Não há Redis (ADR-028).
4. **Isolamento em duas camadas:** (a) autorização e escopo por `organization_id` na API; (b) RLS no PostgreSQL com contexto por transação (ADR-021).
5. **Onde cada regra vive:**

| Tipo de lógica | Onde |
|---|---|
| Autenticação (contas, sessões, senhas, OAuth, 2FA) | Better Auth montado na API |
| Autorização (função na organização, permissões, posse do recurso) | Módulo `authz` + políticas de cada módulo na API |
| Regras de negócio (disponibilidade, agendamento, pagamentos, assinaturas) | Serviços TypeScript dos módulos |
| Invariantes que não podem falhar | PostgreSQL: constraints, FKs, trigger de transições, RLS |
| Trabalho assíncrono e agendado | Worker pg-boss, alimentado por outbox transacional |
| Validação de entrada/saída | Schemas Zod compartilhados (`packages/shared`), aplicados no Fastify e nos formulários |

## 2. Estrutura de diretórios (proposta)

```
barber/
├─ apps/
│  ├─ api/                               # Fastify — monólito modular (processos api e worker)
│  │  ├─ src/
│  │  │  ├─ main.ts                      # entrada do processo HTTP
│  │  │  ├─ worker.ts                    # entrada do processo de filas
│  │  │  ├─ app.ts                       # monta o Fastify (plugins, módulos, rotas)
│  │  │  ├─ config/env.ts                # variáveis de ambiente validadas com Zod
│  │  │  ├─ infra/
│  │  │  │  ├─ db/                       # pool pg, cliente Drizzle, withDbContext (RLS)
│  │  │  │  │  └─ schema/                # schema Drizzle, um arquivo por módulo
│  │  │  │  ├─ queue/                    # pg-boss, relay do outbox, registro de workers
│  │  │  │  ├─ storage/                  # cliente S3 do R2, pré-assinatura
│  │  │  │  ├─ mail/                     # Resend via HTTP (sem SDK), modo log em dev, templates pt-BR
│  │  │  │  ├─ push/                     # adaptador Expo Push
│  │  │  │  └─ observability/            # logger pino (redação), request-id
│  │  │  ├─ auth/                        # instância Better Auth, plugin Fastify, guards de sessão
│  │  │  ├─ shared/                      # erros de domínio, authz, idempotência, outbox, paginação
│  │  │  └─ modules/
│  │  │     ├─ identity/                 # perfil, contextos do usuário, exclusão de conta
│  │  │     ├─ organizations/            # cadastro, configurações, publicação, fotos
│  │  │     ├─ staff/                    # membros, convites, barbeiros
│  │  │     ├─ catalog/                  # serviços, barbeiro↔serviço
│  │  │     ├─ scheduling/               # funcionamento, jornadas, exceções, disponibilidade
│  │  │     ├─ customers/
│  │  │     ├─ appointments/             # criação, cancelamento, remarcação, status, expiração
│  │  │     ├─ marketplace/              # busca e páginas públicas
│  │  │     ├─ payments/                 # pagamentos, webhooks
│  │  │     │  └─ gateway/               # interface PaymentGateway + provedores
│  │  │     ├─ billing/                  # planos, assinaturas, faturas, entitlements
│  │  │     ├─ reviews/
│  │  │     ├─ notifications/            # caixa de entrada, push tokens, envio
│  │  │     ├─ files/                    # metadados de arquivos, upload R2
│  │  │     ├─ admin/                    # endpoints do SUPER_ADMIN
│  │  │     └─ audit/
│  │  │        └─ (cada módulo) routes.ts  service.ts  repository.ts  policies.ts  jobs.ts  index.ts  *.test.ts
│  │  ├─ drizzle/                        # migrations SQL versionadas (geradas + customizadas) e meta
│  │  ├─ test/                           # integração: RLS, concorrência, webhooks, filas
│  │  ├─ drizzle.config.ts
│  │  └─ Dockerfile
│  ├─ mobile/                            # Expo (estrutura da revisão 1 mantida; dados via api-client)
│  │  ├─ app/                            # Expo Router: (auth) (customer) (org)/[orgId] barbearia/[slug]
│  │  └─ src/{features,design-system,lib,stores}
│  ├─ admin/                             # Next.js — SUPER_ADMIN
│  └─ web/                               # Next.js — /barbearia/[slug] (Fase 3, P-14)
├─ packages/
│  ├─ shared/                            # schemas Zod (entrada/saída), enums, códigos de erro, regras puras
│  └─ api-client/                        # cliente HTTP tipado da API, usado por mobile, admin e web
├─ infra/
│  ├─ docker/
│  │  ├─ compose.dev.yml                 # postgres (somente local)
│  │  └─ compose.prod.yml                # VPS: caddy, api, worker, postgres, admin, web (ADR-029)
│  ├─ postgres/init/                     # criação dos papéis de banco (migrator, app, worker)
│  └─ backup/                            # imagem/scripts de dump lógico, criptografia, envio ao R2, teste de restauração
├─ docs/
├─ .github/workflows/                    # ci.yml, deploy.yml, backup-restore-check.yml
├─ package.json  pnpm-workspace.yaml  tsconfig.base.json  .npmrc
└─ .env.example (por app)
```

### Regras de módulo
- Cada módulo expõe apenas o seu `index.ts` (serviço público e tipos). Outros módulos **não** importam `repository.ts` nem tabelas alheias — regra aplicada por `no-restricted-imports` no ESLint.
- `routes.ts` só faz: schema de entrada/saída, guard de autorização, chamada ao serviço. Sem regra de negócio.
- `repository.ts` é o único lugar com consultas Drizzle; toda função recebe o contexto (`DbContext`) da requisição.
- Efeitos colaterais entre módulos (ex.: pagamento confirmado → confirmar agendamento → notificar) passam por eventos do outbox, não por chamadas encadeadas que atravessam transações.

## 3. API

- REST JSON versionada em `/v1`. Grupos:

| Prefixo | Público-alvo | Autorização |
|---|---|---|
| `/v1/auth/*` | todos | rotas do Better Auth |
| `/v1/me/*` | usuário autenticado | sessão |
| `/v1/public/*` | marketplace, web pública | sem login; rate limit por IP |
| `/v1/customer/*` | cliente (agendamentos, pagamentos, avaliações próprios) | sessão + posse do recurso |
| `/v1/orgs/:orgId/*` | equipe da organização | sessão + vínculo + função/permissão |
| `/v1/admin/*` | SUPER_ADMIN | sessão + `platform_admins` + 2FA + sessão recente |
| `/v1/webhooks/:provider` | gateways | assinatura do provedor |
| `/health`, `/ready` | infraestrutura | rede interna |

- Validação com `fastify-type-provider-zod` usando schemas de `packages/shared`. **Schemas de resposta obrigatórios**: o serializador do Fastify remove campos não declarados, evitando vazamento acidental de colunas.
- Erros no formato `{ "error": { "code": "SLOT_UNAVAILABLE", "message": "..." , "requestId": "..." } }`; códigos estáveis em `packages/shared`; sem stack/SQL para o cliente.
- `Idempotency-Key` obrigatório em criação de agendamento, pagamento e outras operações não idempotentes (ADR-025).
- Paginação por cursor. Documentação OpenAPI gerada (`@fastify/swagger`), exposta somente fora de produção.
- Plugins Fastify: `@fastify/helmet`, `@fastify/cors` (lista explícita de origens), `@fastify/rate-limit` (memória; instância única), `@fastify/swagger`. Logger pino nativo com redação de campos sensíveis.

## 4. Autenticação (Better Auth)

Better Auth roda **dentro da API**, montado em `/v1/auth/*`, com adaptador Drizzle (tabelas no mesmo PostgreSQL, sob as mesmas migrations).

| Item | Configuração proposta |
|---|---|
| Métodos | e-mail + senha (verificação de e-mail obrigatória), Google, Apple (P-16) |
| IDs | UUID gerado pelo banco (compatível com as FKs do domínio) |
| Sessões | sessões no PostgreSQL (sem `secondaryStorage`); expiração de 30 dias com renovação deslizante |
| Mobile | plugin `@better-auth/expo`: cookie de sessão guardado em `expo-secure-store` e enviado em cada requisição; esquema do app em `trustedOrigins`; login social via navegador + deep link |
| Web/admin | cookie `httpOnly`, `Secure`, `SameSite=Lax`; a API é servida no mesmo site (subdomínio `api.` ou rewrite do Next.js), conforme P-15 |
| 2FA | plugin `twoFactor` (TOTP + códigos de recuperação); **obrigatório** para SUPER_ADMIN |
| Rate limit | rate limit nativo do Better Auth em memória (instância única, ADR-028): login e cadastro 5/min por IP, recuperação 3/min, 2FA 5/min |
| E-mails | verificação, redefinição de senha e convites pelo provedor de e-mail (P-27), enviados via fila |
| Exclusão de conta | endpoint próprio: revoga sessões, anonimiza dados pessoais, preserva registros financeiros exigidos por lei |

**Better Auth é usado apenas para autenticação.** Organizações, vínculos, funções e permissões são do domínio (módulos `staff` e `authz`), não do plugin `organization` (ADR-020): o domínio precisa de barbeiros com perfil profissional, FKs compostas, RLS e regras próprias de permissão.

## 5. Autorização

Fluxo de uma requisição autenticada:

```
requisição → [auth] Better Auth getSession(headers) → request.user
           → [tenant] (rotas /orgs/:orgId) carrega vínculo ativo → request.tenant = { orgId, role, barberId?, flags }
           → [policy] verificação da ação no módulo (ex.: appointments.canCancel(actor, appointment))
           → [db] withDbContext({ userId, orgId, scope }) abre transação, define contexto RLS
           → serviço → repositório (sempre filtrando por organization_id)
```

- **Funções por relacionamento:** `platform_admins` (SUPER_ADMIN), `organization_members.role` (owner/manager/barber), `barbers` (perfil profissional), cliente = qualquer conta autenticada (+ `customers` por organização).
- **Sem funções no token/sessão:** o vínculo é lido do banco a cada requisição (consulta indexada). Mudanças de função e desligamentos valem imediatamente (ADR-014).
- **Matriz de permissões** centralizada em `shared/authz` (ação × função × flags da organização, P-19) e testada por tabela de casos.
- **Rotas de admin:** exigem registro em `platform_admins`, `twoFactorEnabled = true` e sessão criada há menos de 12 h; toda escrita gera `audit_logs`.
- **Contexto ativo no app** (cliente ou organização) é só de interface; não concede permissão.

## 6. Armazenamento (Cloudflare R2)

Acesso via API compatível com S3 (`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`).

| Bucket | Acesso | Conteúdo |
|---|---|---|
| `barber-public-{env}` | leitura pública via domínio próprio de CDN (`cdn.<marca>`), escrita só por URL pré-assinada | logotipos, capas, fotos, avatares |
| `barber-private-{env}` | apenas URLs pré-assinadas de leitura (curta duração) | documentos e arquivos não públicos (quando houver requisito) |
| `barber-backups-{env}` | apenas o job de backup (token próprio, sem acesso da API) | dumps criptografados do PostgreSQL |

Fluxo de upload:
1. App → `POST /v1/files/uploads` com `purpose` (ex.: `org_photo`), `contentType`, `sizeBytes`.
2. API autoriza (ex.: OWNER/MANAGER da organização), valida tipo/tamanho por finalidade, cria `files` com status `pending` e chave gerada pelo servidor (`orgs/{orgId}/photos/{uuid}.webp` — o cliente nunca escolhe a chave) e devolve URL `PUT` pré-assinada (validade de 5 min, com `Content-Type` e `Content-Length` assinados).
3. App envia o arquivo direto ao R2.
4. App → `POST /v1/files/:id/complete`. A API confere o objeto (`HEAD`: existência, tamanho, tipo), marca `ready` e vincula à entidade.
5. Job de limpeza remove uploads `pending` antigos e arquivos `deleted`/órfãos.

Credenciais R2 ficam apenas na API/worker, com tokens restritos por bucket.

## 7. Filas e processamento assíncrono (PostgreSQL + pg-boss)

> Revisão 3 (ADR-028): o texto abaixo descreve o desenho com BullMQ; as mesmas filas e regras valem com pg-boss. Diferenças: o relay entrega ao pg-boss (`singletonKey` = id do evento, no lugar de `jobId`); jobs atrasados usam `startAfter`; recorrentes usam `schedule` (cron); não há Redis para configurar nem perder.

### Outbox transacional
Enfileirar no Redis dentro de uma transação do PostgreSQL não é atômico. Por isso:
1. O serviço grava o evento em `outbox_events` **na mesma transação** da mudança de negócio.
2. O relay do outbox (no worker, a cada ~1 s, com `FOR UPDATE SKIP LOCKED`) publica no BullMQ com `jobId = id do evento` e marca `dispatched_at`.
3. Os handlers são idempotentes (verificam estado atual no banco antes de agir).

Resultado: nenhum evento confirmado no banco se perde; nenhum job roda antes do commit.

### Filas

| Fila | Jobs | Observações |
|---|---|---|
| `notifications` | enviar push (Expo), enviar e-mail | retries com backoff exponencial; tokens inválidos desativados |
| `appointments` | expirar pendentes de pagamento (job atrasado por agendamento), lembretes (job atrasado com `jobId` determinístico, substituído em remarcação/cancelamento) | o handler confere o estado antes de agir |
| `payments` | processar evento de webhook, reconciliar pagamentos pendentes com o gateway | idempotente por `provider_event_id` |
| `billing` | renovações, entrada/saída de carência, avisos de assinatura | jobs recorrentes diários |
| `maintenance` | limpeza de uploads, sessões expiradas, chaves de idempotência vencidas; **reconciliação** (recria lembretes/expirações a partir do PostgreSQL) | jobs recorrentes |

- O worker roda em processo separado; a API nunca espera um job.
- Falhas definitivas vão para estado `failed` do BullMQ, com alerta; reprocessamento manual pelo admin (fase 6).
- Jobs ficam no mesmo PostgreSQL (schema `pgboss`), cobertos pelos mesmos backups. A reconciliação recria lembretes/expirações a partir do estado dos agendamentos após uma restauração.

## 8. Banco de dados e migrations

- PostgreSQL 16+ com `postgis` e `btree_gist`. Driver `pg` (node-postgres) com pool; compatível com poolers em modo transação.
- **Drizzle ORM** para schema e consultas tipadas; **drizzle-kit** gera migrations SQL versionadas em `apps/api/drizzle/`.
- Recursos que o drizzle-kit não expressa (constraint de exclusão, tipos PostGIS, triggers, funções, policies RLS, papéis) ficam em **migrations SQL customizadas** (`drizzle-kit generate --custom`) na mesma sequência.
- Migrations só avançam; nunca editar migration aplicada; `drizzle-kit push` proibido fora do ambiente local.
- Aplicação de migrations: job dedicado no deploy, com o papel `barber_migrator`, **antes** da nova versão da API subir. Mudanças destrutivas em duas etapas (expandir → migrar código → contrair).
- CI verifica que o schema TypeScript e as migrations estão sincronizados (`drizzle-kit generate` não deve produzir diferença).

Detalhes em [DATABASE.md](DATABASE.md).

## 9. Backups e recuperação

> Revisão 3 (ADR-029): na VPS, a camada 1 (PITR) é **WAL-G** com arquivamento contínuo de WAL e base backup diário no R2. As demais camadas continuam.

Metas propostas (P-29): **RPO ≤ 5 min**, **RTO ≤ 2 h** para o PostgreSQL de produção.

| Camada | Como | Retenção |
|---|---|---|
| 1. PITR (point-in-time recovery) | Recurso do PostgreSQL gerenciado (base backup + WAL contínuo). Se auto-hospedado: pgBackRest com repositório no R2 | 7–14 dias |
| 2. Dump lógico independente | Job agendado (`infra/backup`): `pg_dump -Fc` com papel somente leitura → criptografia (`age`, chave pública no job, privada fora da infraestrutura) → R2 `barber-backups` | diários 35 dias; mensais 12 meses |
| 3. Imutabilidade | Regras de retenção/bloqueio do bucket de backups no R2; token do job apenas com escrita | — |
| 4. Teste de restauração | Workflow semanal: baixa o último dump, restaura em PostgreSQL efêmero, aplica verificação de migrations e consultas de sanidade (contagens, constraints); falha gera alerta | — |

Procedimentos documentados (runbook na Fase 7): restauração para um ponto no tempo, restauração de dump em novo servidor, troca de `DATABASE_URL`, reprocessamento do outbox e reconciliação de filas após restauração.

R2 de arquivos públicos usa versionamento/retenção conforme custo.

## 10. Apps clientes

### Mobile (Expo)
Estrutura, navegação por contexto e design system da revisão 1 mantidos. Mudanças:
- Dados via `packages/api-client` + TanStack Query (nenhum SDK de banco no app).
- Autenticação com o cliente Better Auth + plugin Expo (`expo-secure-store`).
- Uploads via URL pré-assinada; imagens públicas via CDN do R2.
- Zustand apenas para o contexto ativo (ADR-013).

### Admin (Next.js)
- Consome somente a API (`/v1/admin/*`), sem acesso direto ao banco.
- Server Components repassam o cookie de sessão à API; ações via Server Actions que chamam a API.
- Domínio próprio, `noindex`; acesso exige SUPER_ADMIN com 2FA (§5).

### Web pública (Next.js, Fase 3, P-14)
- Consome `/v1/public/*`; páginas `/barbearia/[slug]` com SSR/ISR para SEO.

## 11. Ambientes, Docker e CI/CD

| Ambiente | Composição |
|---|---|
| Local | `infra/docker/compose.dev.yml`: PostgreSQL (emulador do R2 em aberto, P-28). API e worker rodam no host com hot reload; sem RESEND_API_KEY o worker mostra os e-mails no log |
| prod | VPS Hostinger (ADR-029): Docker Compose com imagens do GHCR, PostgreSQL sem porta pública, WAL-G → R2, monitoramento. Ambiente de homologação separado só quando houver orçamento |

- **Docker:** um `Dockerfile` multi-stage para `apps/api` (imagem não-root, Node LTS, apenas dependências de produção); comandos `api`, `worker` e `migrate`. `infra/backup` tem imagem própria (pg_dump, age, cliente S3).
- **Variáveis de ambiente** validadas com Zod na inicialização (processo não sobe com configuração inválida). Apps recebem apenas URL da API e URL da CDN.
- **CI (GitHub Actions)** em PRs: install → lint → typecheck → testes unitários → serviço PostgreSQL → migrations do zero → testes de integração (RLS, concorrência, webhooks, filas) → verificação de sincronia do Drizzle → build da imagem → varredura de segredos.
- **CD:** imagem publicada no GHCR → job `migrate` → deploy de `api` e `worker` (dev automático na `main`; prod com aprovação manual).
- Builds mobile via EAS (`development`, `preview`, `production`).

## 12. Observabilidade

- Logs JSON (pino) com `requestId`/`jobId`, sem dados pessoais nem segredos.
- `/health` (processo vivo) e `/ready` (PostgreSQL acessível).
- Métricas de filas (tamanho, falhas, latência) e alertas: fila parada, falhas repetidas, backup ou teste de restauração falho, erro 5xx elevado.
- Monitoramento de erros: P-25.

## 13. Padrões de desenvolvimento

### Código
- TypeScript `strict` + `noUncheckedIndexedAccess`; `any` proibido por lint (exceções justificadas em comentário).
- ESLint + Prettier na raiz; fronteiras entre módulos com `no-restricted-imports`.
- Nomes: arquivos `kebab-case.ts`, componentes `PascalCase.tsx`, hooks `useXxx`, tabelas/colunas `snake_case` (Drizzle com `casing: 'snake_case'`), enums do banco em minúsculas espelhados em `packages/shared`.
- Dinheiro em centavos inteiros; instantes em ISO-8601 com offset; conversão de fuso com `@date-fns/tz` (dependência justificada: fusos IANA na API e no app).
- Nenhuma consulta fora de `repository.ts`; nenhuma regra de negócio em rotas ou telas.

### Banco
- Toda tabela de tenant: `organization_id`, FK composta, RLS habilitado e forçado, testes de isolamento **no mesmo PR**.

### Git
- Branches `feat/…`, `fix/…`, `chore/…`, `docs/…`; PR com CI verde; Conventional Commits; `docs/PROGRESS.md` atualizado a cada tarefa concluída do roadmap.

## 14. Estratégia de testes

| Nível | Ferramenta | Cobre |
|---|---|---|
| Unitário (API e shared) | Vitest | regras puras: disponibilidade, transições, matriz de permissões, cálculos de preço |
| Integração (API) | Vitest + `app.inject` + PostgreSQL real | rotas, autenticação, autorização, isolamento entre organizações, webhooks, outbox, jobs |
| Banco | Vitest + `pg` conectando com o papel `barber_app` | RLS sem contexto (zero linhas), contexto de outra organização, papéis sem `BYPASSRLS`, constraints e triggers |
| Concorrência | Vitest com N requisições/conexões paralelas | reservas simultâneas: exatamente 1 sucesso; idempotência de criação e de webhooks |
| Mobile | Jest (`jest-expo`) + React Native Testing Library | hooks, formulários, componentes |
| Web/admin | Vitest; Playwright na Fase 7 | componentes, guards, fluxos críticos |
| E2E mobile | Maestro (Fase 7, P-26) | fluxo de agendamento |

## 15. Design system (direção inicial)

> Tema definido (ADR-037): escuro, 60% grafite `#15171C`, 30% creme `#E6DCC8`, 10% verde `#3BE38B`. Tokens em `packages/ui/src/theme.ts` (pacote `@barber/ui`, compartilhado pelo app de gestão `apps/mobile` e pelo app do cliente `apps/cliente`, ADR-043).

Mantida da revisão 1 (depende de P-10): base grafite, superfícies neutras quentes, acento latão/âmbar; tokens de cor (claro/escuro), tipografia, espaçamento base 4, raios, elevação e movimento; componentes base (Button, Field, Select, DateStrip, TimeSlotGrid, Card, ListItem, Avatar, StatusBadge, Rating, BottomSheet, Toast, EmptyState, ErrorState, Skeleton, TabBar, Header); contraste AA, alvos ≥ 44pt, fonte dinâmica.

## 16. Custos operacionais

> Revisão 3 (ADR-029): no lançamento o custo de infraestrutura é a VPS que já existe (KVM 1) + R2 (backups e arquivos, provavelmente dentro da faixa gratuita) + Resend (plano gratuito no início) + domínio. A tabela abaixo é a referência para quando migrar para serviços gerenciados.

### Custos financeiros estimados (lançamento, valores mensais aproximados em USD; confirmar no momento da contratação)

| Item | Faixa | Observação |
|---|---|---|
| PostgreSQL gerenciado com PITR | 25–70 | menor instância com PITR e PostGIS |
| Containers `api` + `worker` (2 ambientes) | 15–60 | |
| Cloudflare R2 | 0–10 | 10 GB grátis; sem custo de saída |
| E-mail transacional | 0–20 | conforme P-27 |
| Monitoramento de erros | 0–26 | P-25 |
| EAS (builds Expo) | 0–19 | plano gratuito pode bastar no início |
| Domínio | ~1–2 | |
| Lojas | Apple US$ 99/ano · Google US$ 25 (único) | |
| **Total estimado** | **~US$ 60–240/mês** | sem taxas do gateway de pagamento (percentual por transação) |

Uma VPS com tudo em Docker reduziria o custo para ~US$ 20–40/mês, mas transfere para a equipe PITR, atualizações de segurança, failover e monitoramento (ver P-17).

### Custos não financeiros (responsabilidades que eram do Supabase)
- Segurança da autenticação: configuração, atualizações do Better Auth, rate limit, fluxos de e-mail.
- Operação do PostgreSQL: atualizações, conexões, espaço, desempenho.
- Backups e **testes de restauração periódicos**.
- Pipeline de deploy, migrations, rollback.
- Monitoramento, alertas e plantão mínimo.
- Mais código próprio para manter (API completa para tudo o que antes era acesso direto via RLS).
