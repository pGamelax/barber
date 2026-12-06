# DATABASE — Modelo de dados inicial

> Revisão 2 (Fase 0): PostgreSQL próprio, acessado **somente** pela API Fastify via Drizzle ORM. Autenticação com tabelas do Better Auth.
> Revisão 3: `postgis` e `organizations.location` entram com o marketplace (ADR-030); fila pg-boss no schema `pgboss` (ADR-028).
> Status: **proposta**. As migrations serão escritas a partir da Fase 1, por módulo.
> Itens dependentes de aprovação: `P-xx` ([DECISIONS.md](DECISIONS.md#parte-2--decisões-pendentes-de-aprovação)).

## 1. Princípios

1. **Multi-tenancy por linha:** schema compartilhado; toda tabela de tenant tem `organization_id not null`.
2. **Isolamento em duas camadas:** a API sempre filtra por `organization_id`; o PostgreSQL aplica **RLS** com contexto definido por transação (§3). Sem contexto, as consultas retornam zero linhas (falha fechada).
3. **Integridade entre tenants por FK composta:** tabelas-pai expõem `unique (id, organization_id)`; filhas referenciam `(x_id, organization_id)`. Nem um bug na API consegue ligar um agendamento da barbearia A a um barbeiro da B.
4. **Funções por relacionamento**, nunca por campo global (`organization_members`, `platform_admins`).
5. **Dinheiro em centavos** (`integer`) + `currency char(3)` (padrão `BRL`).
6. **Tempo:** instantes em `timestamptz`; horários recorrentes em `time` + `organizations.timezone` (IANA).
7. **Snapshots** de preço/duração no agendamento.
8. **Sem exclusão física** de entidades de negócio relevantes (organizações, agendamentos, pagamentos, assinaturas): usar `status`, `is_active`, `archived_at`.
9. Colunas padrão: `id uuid default gen_random_uuid()`, `created_at timestamptz default now()`, `updated_at` atualizado pela aplicação (Drizzle `$onUpdate`) e por trigger nas tabelas críticas.
10. **Migrations Drizzle versionadas**; recursos não suportados pelo drizzle-kit em migrations SQL customizadas na mesma sequência.

## 2. Extensões, schemas e papéis

| Item | Uso | Fase |
|---|---|---|
| `btree_gist` | Constraints de exclusão (uuid `=` + range `&&`) | 1 |
| `postgis` | `geography(Point, 4326)`, `ST_DWithin`, ordenação por distância | Marketplace (ADR-030) |
| `citext` | `slug` e e-mails sem diferenciar maiúsculas | 1 |
| `pg_trgm`, `unaccent` | Busca textual | Marketplace |
| schema `public` | Tabelas da aplicação | 1 |
| schema `app` | Funções auxiliares de RLS (`app.current_user_id()` etc.) | 1 |

### Papéis de banco

| Papel | Usado por | Características |
|---|---|---|
| `barber_migrator` | Job de migrations | Dono das tabelas; não usado em tempo de execução |
| `barber_app` | Processo `api` | `NOSUPERUSER`, `NOBYPASSRLS`; somente `select/insert/update/delete` concedidos tabela a tabela; **sem `delete`** em tabelas de histórico |
| `barber_worker` | Processo `worker`, processamento de webhooks | `BYPASSRLS` (jobs atravessam organizações: expirações, lembretes, cobrança); grants mínimos por tabela |
| `barber_backup` | Job de backup | Somente leitura |

Todas as tabelas de tenant: `enable row level security` **e** `force row level security`.

## 3. RLS como defesa adicional

A API abre uma transação por operação (`withDbContext`) e define variáveis locais à transação (`set_config(..., true)`), seguras com poolers em modo transação:

| Variável | Conteúdo |
|---|---|
| `app.user_id` | usuário autenticado (vazio para público) |
| `app.org_id` | organização da rota `/v1/orgs/:orgId` (vazio fora dela) |
| `app.scope` | `tenant` · `customer` · `public` · `admin` |

Funções auxiliares (`app.current_user_id()`, `app.current_org_id()`, `app.current_scope()`; `stable`; retornam `null` se a variável não existir).

Padrões de policy:

```sql
-- Tabelas de tenant: equipe da organização em contexto
create policy tenant_isolation on public.services
  for all to barber_app
  using      (app.current_scope() = 'tenant' and organization_id = app.current_org_id())
  with check (app.current_scope() = 'tenant' and organization_id = app.current_org_id());

-- Dados do próprio cliente (agendamentos, pagamentos, avaliações)
create policy customer_own on public.appointments
  for select to barber_app
  using (app.current_scope() = 'customer'
         and customer_id in (select app.current_customer_ids()));   -- security definer, via customers.user_id

-- Leitura pública do marketplace (somente select, somente organizações publicadas e operacionais)
create policy public_read on public.services
  for select to barber_app
  using (app.current_scope() = 'public'
         and organization_id in (select app.published_org_ids()));

-- SUPER_ADMIN (escopo definido pela API somente após verificar platform_admins + 2FA)
create policy admin_read on public.services
  for select to barber_app using (app.current_scope() = 'admin');
```

O que a RLS garante: nenhuma consulta com contexto de uma organização lê/escreve outra; consultas sem contexto não veem nada; o escopo público só lê. O que **não** fica na RLS: a diferença entre OWNER, MANAGER e BARBER dentro da mesma organização — isso é autorização da API (ADR-021). As colunas expostas são controladas pelos schemas de resposta da API.

Tabelas do Better Auth (`users`, `sessions`, `accounts`, `verifications`, `two_factors`) não são de tenant: sem RLS, acessíveis apenas aos papéis da API, nunca expostas diretamente.

## 4. Tipos enumerados

```sql
create type org_role            as enum ('owner', 'manager', 'barber');
create type member_status       as enum ('invited', 'active', 'disabled');
create type organization_status as enum ('active', 'suspended');
create type appointment_status  as enum ('pending', 'confirmed', 'completed', 'cancelled', 'no_show');
create type appointment_source  as enum ('marketplace', 'direct_link', 'manual');
create type payment_mode        as enum ('in_person', 'online');
create type payment_method      as enum ('in_person', 'pix', 'card');
create type payment_status      as enum ('pending', 'processing', 'succeeded', 'failed', 'cancelled', 'refunded');
create type subscription_status as enum ('trialing', 'active', 'past_due', 'canceled', 'expired');
create type invoice_status      as enum ('open', 'paid', 'failed', 'void');
create type exception_kind      as enum ('unavailable', 'available');
create type file_status         as enum ('pending', 'ready', 'deleted');
```

Declarados com `pgEnum` no Drizzle e espelhados em `packages/shared`.

## 5. Diagrama de relacionamentos

```mermaid
erDiagram
  users ||--o{ sessions : "sessões"
  users ||--o{ accounts : "credenciais/OAuth"
  users ||--o| two_factors : "2FA"
  users ||--o| platform_admins : "pode ser"
  users ||--o{ organization_members : "participa"
  organizations ||--o{ organization_members : "tem"
  organizations ||--o{ organization_photos : "tem"
  organizations ||--o{ barbers : "tem"
  users |o--o{ barbers : "conta do profissional"
  organizations ||--o{ services : "oferece"
  barbers ||--o{ barber_services : "executa"
  services ||--o{ barber_services : "executado por"
  organizations ||--o{ business_hours : "funciona"
  barbers ||--o{ barber_availability : "trabalha"
  organizations ||--o{ availability_exceptions : "bloqueios/exceções"
  organizations ||--o{ customers : "atende"
  users |o--o{ customers : "conta do cliente"
  customers ||--o{ appointments : "agenda"
  barbers ||--o{ appointments : "atende"
  appointments ||--|{ appointment_services : "contém"
  appointments ||--o{ appointment_status_history : "histórico"
  appointments ||--o{ payments : "pago por"
  appointments ||--o| reviews : "avaliado"
  plans ||--o{ plan_prices : "preços"
  plan_prices ||--o{ subscriptions : "assinado"
  organizations ||--o{ subscriptions : "assina"
  subscriptions ||--o{ subscription_invoices : "cobranças"
  users ||--o{ push_tokens : "dispositivos"
  users ||--o{ notifications : "recebe"
  files ||--o{ organization_photos : "arquivo"
```

## 6. Tabelas

### 6.1 Autenticação (Better Auth, schema gerado pelo CLI e mantido nas migrations Drizzle)

| Tabela | Conteúdo principal |
|---|---|
| `users` | `id uuid`, `name`, `email` (único), `email_verified`, `image`, `two_factor_enabled`, campos adicionais do domínio: `phone` (E.164), `avatar_file_id → files`, `deleted_at` |
| `sessions` | `id`, `user_id`, `token` (único), `expires_at`, `ip_address`, `user_agent`, `created_at` |
| `accounts` | provedor (`credential`, `google`, `apple`), `account_id`, hash de senha (somente provedor `credential`), tokens OAuth |
| `verifications` | tokens de verificação de e-mail e redefinição de senha |
| `two_factors` | segredo TOTP e códigos de recuperação (criptografados pelo Better Auth) |

Os nomes de tabela/coluna são configurados no Better Auth para seguir `snake_case` plural.

### 6.2 Plataforma

**`platform_admins`** — `user_id` PK → users, `created_by`, `created_at`. Inserção apenas por comando de linha protegido (bootstrap) ou por outro admin, com auditoria.

### 6.3 Organizações

**`organizations`**

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| slug | citext unique | `^[a-z0-9]+(-[a-z0-9]+)*$`, 3–60 caracteres, lista de reservados |
| name, description | text | |
| phone, email | text | contato público |
| timezone | text | IANA, default `America/Sao_Paulo`, validado por trigger contra `pg_timezone_names` |
| address_line, address_number, address_complement, district, city, state, postal_code, country | text | `country` default `BR` |
| location | geography(Point,4326) | índice GIST; origem: P-09 |
| logo_file_id, cover_file_id | uuid → files | |
| status | organization_status | `suspended` apenas por SUPER_ADMIN |
| is_published | boolean | visível no marketplace |
| booking_slot_interval_minutes | smallint | default 15 |
| min_booking_notice_minutes | integer | default 60 |
| max_booking_days_ahead | smallint | default 30 |
| cancellation_window_minutes | integer | P-04 |
| auto_confirm_appointments | boolean | P-05 |
| managers_can_manage_staff, barbers_can_manage_own_availability, barbers_can_block_time | boolean | P-19 |
| rating_avg numeric(3,2), rating_count integer | | atualizados na mesma transação da avaliação |
| created_at, updated_at | timestamptz | |

**`organization_members`** — `id`, `organization_id`, `user_id`, `role org_role`, `status member_status`, timestamps. `unique (organization_id, user_id)`; índice `(user_id, organization_id) where status = 'active'`. Trigger: impede remover/rebaixar o último `owner` ativo.

**`organization_invitations`** (Fase 2) — `organization_id`, `email citext`, `role`, `token_hash`, `invited_by`, `expires_at`, `accepted_at`, `revoked_at`.

**`organization_photos`** — `id`, `organization_id`, `file_id → files`, `position`, `created_at`.

### 6.4 Profissionais e serviços

**`barbers`** — `id` (`unique (id, organization_id)`), `organization_id`, `user_id` **nullable** (P-13), `display_name`, `bio`, `avatar_file_id`, `is_active`, `accepts_online_booking`, timestamps. `unique (organization_id, user_id)`. Limite `max_barbers` do plano verificado pelo serviço e por trigger.

**`services`** — `id` (`unique (id, organization_id)`), `organization_id`, `name`, `description`, `duration_minutes smallint > 0` (múltiplo de 5), `buffer_after_minutes smallint default 0` (P-08), `price_cents >= 0`, `currency`, `is_active`, `position`.

**`barber_services`** — PK `(barber_id, service_id)`, `organization_id`, FKs compostas. Preço por profissional: P-18 (pós-MVP).

### 6.5 Horários e disponibilidade

**`business_hours`** — `organization_id`, `weekday` (0 = domingo), `opens_at`, `closes_at` (`opens_at < closes_at`). Várias faixas por dia (intervalos); dia sem faixas = fechado. Exclusão de sobreposição:
`exclude using gist (organization_id with =, weekday with =, tsrange('2000-01-01'::date + opens_at, '2000-01-01'::date + closes_at) with &&)`.

**`barber_availability`** — mesma forma com `barber_id`, `starts_at`, `ends_at`. Disponibilidade efetiva = interseção com `business_hours`.

**`availability_exceptions`** — `organization_id`, `barber_id` nullable (nulo = estabelecimento inteiro), `kind exception_kind`, `starts_at`, `ends_at` (`timestamptz`, `starts_at < ends_at`), `reason`, `created_by`. `all_day` marca folgas de dias inteiros (meia-noite a meia-noite no fuso da barbearia). Limites: até 366 dias por registro, motivo até 120 caracteres. Implementado na migration `0007_hours` + `0008_hours_security` (RLS, `EXCLUDE` das faixas semanais, grants); regras no ADR-042.

### 6.6 Clientes

**`customers`** — `id` (`unique (id, organization_id)`), `organization_id`, `user_id` nullable, `full_name`, `phone`, `email`, `internal_notes` (só equipe), timestamps. `unique (organization_id, user_id) where user_id is not null`. Criado/atualizado pelo serviço de agendamento quando o cliente agenda pelo app. Clientes nunca leem esta tabela (notas internas); seus dados vêm de `users`.

### 6.7 Agendamentos

```sql
create table appointments (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references organizations(id),
  barber_id            uuid not null,
  customer_id          uuid not null,
  status               appointment_status not null default 'pending',
  source               appointment_source not null,
  payment_mode         payment_mode not null,
  starts_at            timestamptz not null,
  ends_at              timestamptz not null,   -- fim do atendimento
  blocked_until        timestamptz not null,   -- fim + buffer; é o que ocupa a agenda
  total_price_cents    integer not null check (total_price_cents >= 0),
  currency             char(3) not null default 'BRL',
  customer_notes       text,
  expires_at           timestamptz,            -- pendente aguardando pagamento online
  created_by           uuid references users(id),
  cancelled_at         timestamptz,
  cancelled_by         uuid references users(id),
  cancellation_reason  text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),

  unique (id, organization_id),
  foreign key (barber_id, organization_id)   references barbers (id, organization_id),
  foreign key (customer_id, organization_id) references customers (id, organization_id),
  check (starts_at < ends_at and ends_at <= blocked_until),

  constraint appointments_no_overlap exclude using gist (
    barber_id with =,
    tstzrange(starts_at, blocked_until, '[)') with &&
  ) where (status in ('pending', 'confirmed', 'completed'))
);
```

A constraint de exclusão é criada em migration SQL customizada (o drizzle-kit não a expressa); o schema Drizzle declara as colunas normalmente.

Índices: `(organization_id, starts_at)`, `(barber_id, starts_at)`, `(customer_id, starts_at desc)`, `(expires_at) where status = 'pending'`.

**`appointment_services`** — `appointment_id`, `organization_id`, `service_id`, snapshots (`service_name`, `duration_minutes`, `buffer_after_minutes`, `price_cents`), `position`. Um agendamento = um profissional, um ou mais serviços em sequência (P-07). Implementado em `0009`/`0010`: PK `(appointment_id, position)`, FKs compostas para `appointments` e `services`, RLS forçada (equipe da barbearia; cliente lê os dos próprios agendamentos), só `SELECT`/`INSERT` para a API (snapshot não muda).

**`appointment_status_history`** — `appointment_id`, `organization_id`, `from_status`, `to_status`, `changed_by`, `reason`, `created_at`. Preenchida por trigger em toda transição.

### 6.8 Pagamentos de clientes

**`payments`** — `id`, `organization_id`, `appointment_id` (FK composta), `method`, `status`, `amount_cents`, `currency`, `provider`, `provider_payment_id` (`unique (provider, provider_payment_id)`), `idempotency_key uuid unique` (também enviada ao gateway), `provider_data jsonb` (QR PIX, status bruto — **nunca dados de cartão**), `paid_at`, `refunded_at`, timestamps.

**`payment_webhook_events`** — `id`, `provider`, `provider_event_id` (`unique (provider, provider_event_id)`), `event_type`, `payload jsonb`, `received_at`, `processed_at`, `attempts`, `processing_error`. Usada para pagamentos e assinaturas. Sem RLS de tenant (acesso apenas do worker e leitura pelo admin).

### 6.9 Assinaturas SaaS

**`plans`** — `id`, `code` unique, `name`, `description`, `entitlements jsonb` (validado por schema Zod; ex.: `{"max_barbers": 3, "online_payments": true, "reports": false}`), `is_public`, `is_active`.

**`plan_prices`** — `id`, `plan_id`, `amount_cents`, `currency`, `billing_interval` (`month`), `provider_price_id`, `is_active`. Mudança de preço = novo registro.

**`subscriptions`** — `id`, `organization_id` (`unique (organization_id) where status in ('trialing','active','past_due')`), `plan_price_id`, `status`, `trial_ends_at`, `current_period_start`, `current_period_end`, `cancel_at_period_end`, `canceled_at`, `grace_until` (P-12), `provider`, `provider_subscription_id`.

**`subscription_invoices`** — `subscription_id`, `organization_id`, `amount_cents`, `status`, `due_at`, `paid_at`, `provider_invoice_id` unique.

O módulo `billing` expõe `getEntitlements(orgId)` e `isOperational(orgId)` (organização não suspensa e assinatura válida ou em carência), usados pelos demais módulos; `app.published_org_ids()` aplica a mesma regra na RLS pública.

### 6.10 Avaliações

**`reviews`** — `id`, `organization_id`, `appointment_id` **unique**, `customer_id`, `barber_id`, `rating smallint check (rating between 1 and 5)`, `comment`, `is_hidden`, `created_at`. O serviço exige agendamento `completed` do próprio cliente; trigger confere o status como defesa.

### 6.11 Notificações

**`push_tokens`** — `user_id`, `expo_push_token` unique, `platform`, `last_seen_at`, `disabled_at`.

**`notifications`** — caixa de entrada: `user_id`, `organization_id` nullable, `type`, `title`, `body`, `data jsonb`, `push_status` (`pending`/`sent`/`failed`/`skipped`), `push_attempts`, `last_error`, `read_at`, `created_at`. O envio é feito pela fila `notifications`.

### 6.12 Infraestrutura da aplicação

**`files`** — metadados dos objetos no R2.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| organization_id | uuid nullable | arquivos da organização |
| owner_user_id | uuid → users | quem enviou |
| bucket | text | `public` / `private` |
| object_key | text unique | gerada pelo servidor |
| purpose | text | `org_logo`, `org_photo`, `barber_avatar`, `user_avatar`… |
| content_type, size_bytes | | validados após o upload |
| status | file_status | |
| created_at, ready_at, deleted_at | timestamptz | |

**`outbox_events`** — `id bigint identity`, `organization_id` nullable, `event_type` (ex.: `appointment.confirmed`), `payload jsonb`, `available_at`, `dispatched_at`, `attempts`, `created_at`. Índice `(dispatched_at, available_at) where dispatched_at is null`. Escrita na mesma transação da mudança de negócio.

**`idempotency_keys`** — `user_id`, `key`, `route`, `request_hash`, `response_status`, `response_body jsonb`, `created_at`, `expires_at`; PK `(user_id, key)`. Inserida no início da transação: uma segunda requisição com a mesma chave aguarda a primeira e recebe a mesma resposta; mesma chave com corpo diferente → `IDEMPOTENCY_KEY_REUSED`.

**`audit_logs`** — `id bigint identity`, `organization_id` nullable, `actor_user_id`, `action`, `entity_type`, `entity_id`, `metadata jsonb` (sem dados sensíveis), `ip_hash`, `created_at`. `barber_app` tem apenas `insert` e `select` (sem `update`/`delete`).

## 7. Resumo de relacionamentos

- `users` (Better Auth) é a identidade: pode ser admin da plataforma, membro de N organizações, profissional em N organizações e cliente de N organizações.
- `organizations` 1:N `organization_members`, `barbers`, `services`, `business_hours`, `availability_exceptions`, `customers`, `appointments`, `subscriptions`, `files`.
- `barbers` N:N `services` via `barber_services`.
- `appointments` N:1 `barbers`, N:1 `customers`, 1:N `appointment_services`, 1:N `payments`, 1:0..1 `reviews`.
- `plans` 1:N `plan_prices` 1:N `subscriptions` 1:N `subscription_invoices`.
- Toda FK entre tabelas de tenant inclui `organization_id`.

## 8. Módulo de agendamento

### 8.1 Fuso horário
- Instantes em `timestamptz`; horários semanais em `time` interpretados no `organizations.timezone`.
- A disponibilidade é calculada para uma **data local do estabelecimento** e devolvida em ISO-8601 com offset.
- Conversões com `@date-fns/tz` (fusos IANA); testes com fusos que adotam horário de verão.
- Apps exibem no fuso do estabelecimento, indicando quando difere do aparelho.

### 8.2 Cálculo de disponibilidade (`scheduling.getAvailableSlots`)
Implementado como **função pura** em TypeScript (testável unitariamente), alimentada por uma consulta que carrega horários, jornadas, exceções e agendamentos ativos do dia:

1. Validar: organização operacional e publicada (origens públicas), serviços ativos e da organização, profissional ativo, `accepts_online_booking`, e que ele executa **todos** os serviços.
2. Duração = Σ `duration_minutes`; ocupação = duração + `buffer_after_minutes` do último serviço (P-08).
3. Janelas do dia = `business_hours` ∩ `barber_availability`, convertidas para instantes no fuso da organização.
4. Somar exceções `available` do profissional; subtrair exceções `unavailable` (profissional e estabelecimento).
5. Subtrair agendamentos `pending`/`confirmed`/`completed` do profissional (`[starts_at, blocked_until)`).
6. Gerar inícios a cada `booking_slot_interval_minutes`, alinhados ao relógio local, cujo intervalo de ocupação caiba inteiro numa janela livre.
7. Filtrar por antecedência mínima e horizonte máximo.
8. Sem profissional escolhido: união dos slots, indicando quais profissionais atendem cada horário.

### 8.3 Criação (`appointments.create`)
Uma transação (`withDbContext`), com `Idempotency-Key`:

1. Validar entrada (Zod) e autorização: origem `manual` só para equipe; `marketplace`/`direct_link` só para o próprio cliente.
2. Registrar a chave de idempotência; se já concluída, devolver a resposta anterior.
3. Resolver/criar `customers` (cliente autenticado → upsert por `user_id`; manual → informado ou novo).
4. Recalcular preço e duração a partir do catálogo (nunca confiar no app) e gravar snapshots.
5. Revalidar o horário com a mesma função de disponibilidade. Exceção: manual fora do horário só para OWNER/MANAGER com confirmação explícita (P-20). **Sobreposição nunca.**
6. `insert`. A constraint `appointments_no_overlap` é a garantia final: com duas transações simultâneas no mesmo horário, a segunda falha com `23P01` e a API responde `409 SLOT_UNAVAILABLE`.
7. Status inicial: online → `pending` com `expires_at = now() + 15 min` (P-06); presencial → `confirmed` se `auto_confirm_appointments`, senão `pending` (P-05).
8. Gravar `outbox_events` (`appointment.created`/`appointment.confirmed`) na mesma transação → notificações, job de expiração e lembrete.

### 8.4 Transições de estado

| De | Para | Quem | Condição |
|---|---|---|---|
| pending | confirmed | OWNER/MANAGER, BARBER do atendimento, sistema | pagamento confirmado ou confirmação manual |
| pending | cancelled | cliente, equipe, sistema | sistema: `expires_at` vencido |
| confirmed | cancelled | cliente | até `starts_at - cancellation_window_minutes` |
| confirmed | cancelled | OWNER/MANAGER, BARBER do atendimento | antes do término, com motivo |
| confirmed | completed | OWNER/MANAGER, BARBER do atendimento | `now() >= starts_at` |
| confirmed | no_show | OWNER/MANAGER, BARBER do atendimento | `now() >= starts_at` |
| completed / cancelled / no_show | — | — | estados finais |

- Regra aplicada no serviço (com mensagens claras) **e** por trigger `before update` no banco (transição inválida → erro), como defesa em profundidade.
- Cancelamento libera o horário imediatamente (a constraint ignora `cancelled`/`no_show`) e remove o lembrete agendado.

### 8.5 Remarcação
Para `pending`/`confirmed`, mesmas regras da criação e, para o cliente, dentro da janela de cancelamento. Atualiza `starts_at/ends_at/blocked_until` na mesma linha (a constraint valida o novo intervalo); substitui o job de lembrete (mesmo `jobId`) e notifica.

### 8.6 Pagamentos online
1. `POST /v1/customer/appointments/:id/payments` (com `Idempotency-Key`) → cria `payments` `pending` e a intenção no gateway; devolve QR PIX/checkout.
2. Webhook → verificação de assinatura → `insert ... on conflict do nothing` em `payment_webhook_events` + outbox, na mesma transação → resposta `200` imediata.
3. Worker processa o evento: consulta o gateway, atualiza `payments` (estados só avançam) e, se `succeeded` e agendamento `pending`, confirma.
4. Pagamento após expiração: se o horário estiver livre, reativa; senão, estorno automático e notificação (regra: P-04).

## 9. Índices previstos

- `organization_members (user_id, organization_id) where status = 'active'`
- `organizations using gist (location)`; `organizations (status, is_published)`; trigram em `name` (Fase 3)
- `appointments` conforme 6.7; `barber_availability (barber_id, weekday)`; `availability_exceptions (organization_id, barber_id, starts_at)`
- `customers (organization_id, phone)`; `notifications (user_id, created_at desc)`; `sessions (user_id)`; `outbox_events` pendentes
- Toda coluna usada em policies RLS (`organization_id`, `user_id`) indexada.

## 10. Migrations

- Diretório: `apps/api/drizzle/` (`NNNN_descricao.sql` + `meta/`).
- Geradas por `drizzle-kit generate` a partir de `src/infra/db/schema/*`; SQL customizado via `drizzle-kit generate --custom` para extensões, papéis, grants, RLS, constraints de exclusão, triggers e funções.
- Aplicadas por `migrate` (migrator programático do Drizzle) com `barber_migrator`, no CI (do zero) e no deploy (antes da API).
- Migration aplicada nunca é editada; correção = nova migration. Mudanças destrutivas em etapas (expandir → migrar → contrair).
