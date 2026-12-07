/**
 * Tabelas de domínio da Fase 1 (DATABASE.md §6).
 *
 * Recursos que o drizzle-kit não expressa ficam na migration SQL customizada
 * `0001_security_and_invariants.sql`: papéis/grants, RLS, constraint de exclusão
 * `appointments_no_overlap`, triggers e funções do schema `app`.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  customType,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth.js";

const citext = customType<{ data: string }>({ dataType: () => "citext" });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

const createdAt = timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true })
  .notNull()
  .defaultNow()
  .$onUpdate(() => new Date());

// ---------------------------------------------------------------- enums
export const orgRole = pgEnum("org_role", ["owner", "manager", "barber"]);
export const memberStatus = pgEnum("member_status", ["invited", "active", "disabled"]);
export const organizationStatus = pgEnum("organization_status", ["active", "suspended"]);
export const appointmentStatus = pgEnum("appointment_status", [
  "pending",
  "confirmed",
  "completed",
  "cancelled",
  "no_show",
]);
export const exceptionKind = pgEnum("exception_kind", ["unavailable", "available"]);
export const appointmentSource = pgEnum("appointment_source", ["marketplace", "direct_link", "manual"]);
export const paymentMode = pgEnum("payment_mode", ["in_person", "online"]);
export const subscriptionStatus = pgEnum("subscription_status", [
  "trialing",
  "active",
  "past_due",
  "canceled",
  "expired",
]);

// ---------------------------------------------------------------- plataforma
export const platformAdmins = pgTable("platform_admins", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt,
});

// ---------------------------------------------------------------- organizações
export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: citext("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
    phone: text("phone"),
    email: text("email"),
    timezone: text("timezone").notNull().default("America/Sao_Paulo"),
    addressLine: text("address_line"),
    addressNumber: text("address_number"),
    addressComplement: text("address_complement"),
    district: text("district"),
    city: text("city"),
    state: text("state"),
    postalCode: text("postal_code"),
    /** Localização para "barbearias perto de você" (ADR-047). Nulas = não aparece na busca. */
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    country: char("country", { length: 2 }).notNull().default("BR"),
    status: organizationStatus("status").notNull().default("active"),
    isPublished: boolean("is_published").notNull().default(false),
    bookingSlotIntervalMinutes: smallint("booking_slot_interval_minutes").notNull().default(15),
    minBookingNoticeMinutes: integer("min_booking_notice_minutes").notNull().default(60),
    maxBookingDaysAhead: smallint("max_booking_days_ahead").notNull().default(30),
    cancellationWindowMinutes: integer("cancellation_window_minutes").notNull().default(120),
    autoConfirmAppointments: boolean("auto_confirm_appointments").notNull().default(true),
    /** Faltas (nos últimos 90 dias) que bloqueiam o agendamento online; 0 = não bloqueia (P-35). */
    noShowBlockThreshold: smallint("no_show_block_threshold").notNull().default(0),
    managersCanManageStaff: boolean("managers_can_manage_staff").notNull().default(true),
    barbersCanManageOwnAvailability: boolean("barbers_can_manage_own_availability").notNull().default(true),
    barbersCanBlockTime: boolean("barbers_can_block_time").notNull().default(true),
    createdAt,
    updatedAt,
  },
  (t) => [
    check(
      "organizations_slug_format",
      sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${t.slug}) between 3 and 60`,
    ),
    check("organizations_slot_interval", sql`${t.bookingSlotIntervalMinutes} between 5 and 120`),
    check("organizations_no_show_threshold", sql`${t.noShowBlockThreshold} between 0 and 20`),
    check(
      "organizations_location",
      sql`(${t.latitude} is null and ${t.longitude} is null) or (${t.latitude} between -90 and 90 and ${t.longitude} between -180 and 180)`,
    ),
    index("organizations_location_idx").on(t.latitude, t.longitude),
  ],
);

export const organizationMembers = pgTable(
  "organization_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: orgRole("role").notNull(),
    status: memberStatus("status").notNull().default("active"),
    createdAt,
    updatedAt,
  },
  (t) => [
    unique("organization_members_org_user_key").on(t.organizationId, t.userId),
    index("organization_members_active_user_idx")
      .on(t.userId, t.organizationId)
      .where(sql`${t.status} = 'active'`),
  ],
);

// ---------------------------------------------------------------- equipe e catálogo
export const barbers = pgTable(
  "barbers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    /** Nulo enquanto o profissional não tem conta (P-13). */
    userId: uuid("user_id").references(() => users.id),
    displayName: text("display_name").notNull(),
    bio: text("bio"),
    isActive: boolean("is_active").notNull().default(true),
    acceptsOnlineBooking: boolean("accepts_online_booking").notNull().default(true),
    /** Foto (media_files.id); nula = iniciais. */
    photoMediaId: uuid("photo_media_id"),
    createdAt,
    updatedAt,
  },
  (t) => [
    unique("barbers_id_org_key").on(t.id, t.organizationId),
    unique("barbers_org_user_key").on(t.organizationId, t.userId),
    index("barbers_org_idx").on(t.organizationId),
  ],
);

export const services = pgTable(
  "services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    description: text("description"),
    durationMinutes: smallint("duration_minutes").notNull(),
    bufferAfterMinutes: smallint("buffer_after_minutes").notNull().default(0),
    priceCents: integer("price_cents").notNull(),
    currency: char("currency", { length: 3 }).notNull().default("BRL"),
    isActive: boolean("is_active").notNull().default(true),
    position: smallint("position").notNull().default(0),
    createdAt,
    updatedAt,
  },
  (t) => [
    unique("services_id_org_key").on(t.id, t.organizationId),
    index("services_org_idx").on(t.organizationId),
    check("services_duration", sql`${t.durationMinutes} > 0 and ${t.durationMinutes} % 5 = 0`),
    check("services_buffer", sql`${t.bufferAfterMinutes} >= 0`),
    check("services_price", sql`${t.priceCents} >= 0`),
    // Fase 2: limites de sanidade (8 h de atendimento, 2 h de intervalo, R$ 10.000) e nome único
    // entre os serviços ativos da barbearia, sem diferenciar maiúsculas.
    check("services_duration_max", sql`${t.durationMinutes} <= 480`),
    check("services_buffer_max", sql`${t.bufferAfterMinutes} <= 120 and ${t.bufferAfterMinutes} % 5 = 0`),
    check("services_price_max", sql`${t.priceCents} <= 1000000`),
    uniqueIndex("services_org_active_name_key")
      .on(t.organizationId, sql`lower(${t.name})`)
      .where(sql`${t.isActive}`),
  ],
);

/** Quais serviços cada profissional faz (Fase 2, entrega 3). */
export const barberServices = pgTable(
  "barber_services",
  {
    barberId: uuid("barber_id").notNull(),
    serviceId: uuid("service_id").notNull(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    createdAt,
  },
  (t) => [
    primaryKey({ name: "barber_services_pkey", columns: [t.barberId, t.serviceId] }),
    foreignKey({
      name: "barber_services_barber_fk",
      columns: [t.barberId, t.organizationId],
      foreignColumns: [barbers.id, barbers.organizationId],
    }),
    foreignKey({
      name: "barber_services_service_fk",
      columns: [t.serviceId, t.organizationId],
      foreignColumns: [services.id, services.organizationId],
    }),
    index("barber_services_service_idx").on(t.serviceId),
    index("barber_services_org_idx").on(t.organizationId),
  ],
);

/**
 * Convites para a equipe (Fase 2, entrega 3). O token nunca é guardado: só o hash SHA-256.
 * Uso único, expira, e só é aceito pela conta com o mesmo e-mail (verificado).
 */
export const organizationInvitations = pgTable(
  "organization_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    email: citext("email").notNull(),
    name: text("name").notNull(),
    role: orgRole("role").notNull(),
    /** Liga o convite a um perfil de profissional já cadastrado sem conta (P-13). */
    barberId: uuid("barber_id"),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: uuid("invited_by")
      .notNull()
      .references(() => users.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: uuid("accepted_by").references(() => users.id),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [
    foreignKey({
      name: "organization_invitations_barber_fk",
      columns: [t.barberId, t.organizationId],
      foreignColumns: [barbers.id, barbers.organizationId],
    }),
    check("organization_invitations_role", sql`${t.role} in ('manager', 'barber')`),
    uniqueIndex("organization_invitations_one_pending")
      .on(t.organizationId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
    index("organization_invitations_org_idx").on(t.organizationId, t.createdAt),
  ],
);

// ---------------------------------------------------------------- clientes
export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    userId: uuid("user_id").references(() => users.id),
    fullName: text("full_name").notNull(),
    phone: text("phone"),
    email: text("email"),
    internalNotes: text("internal_notes"),
    /** Dono liberou o agendamento online: faltas até aqui não contam para o bloqueio (P-35). */
    noShowForgivenAt: timestamp("no_show_forgiven_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    unique("customers_id_org_key").on(t.id, t.organizationId),
    uniqueIndex("customers_org_user_key")
      .on(t.organizationId, t.userId)
      .where(sql`${t.userId} is not null`),
    index("customers_org_phone_idx").on(t.organizationId, t.phone),
    index("customers_user_idx").on(t.userId),
  ],
);

// ---------------------------------------------------------------- agendamentos
export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    barberId: uuid("barber_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    status: appointmentStatus("status").notNull().default("pending"),
    source: appointmentSource("source").notNull(),
    paymentMode: paymentMode("payment_mode").notNull().default("in_person"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    /** Fim + buffer: é o intervalo que ocupa a agenda (constraint de exclusão). */
    blockedUntil: timestamp("blocked_until", { withTimezone: true }).notNull(),
    totalPriceCents: integer("total_price_cents").notNull(),
    currency: char("currency", { length: 3 }).notNull().default("BRL"),
    customerNotes: text("customer_notes"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: uuid("cancelled_by").references(() => users.id),
    cancellationReason: text("cancellation_reason"),
    createdAt,
    updatedAt,
  },
  (t) => [
    unique("appointments_id_org_key").on(t.id, t.organizationId),
    foreignKey({
      name: "appointments_barber_fk",
      columns: [t.barberId, t.organizationId],
      foreignColumns: [barbers.id, barbers.organizationId],
    }),
    foreignKey({
      name: "appointments_customer_fk",
      columns: [t.customerId, t.organizationId],
      foreignColumns: [customers.id, customers.organizationId],
    }),
    check("appointments_interval", sql`${t.startsAt} < ${t.endsAt} and ${t.endsAt} <= ${t.blockedUntil}`),
    check("appointments_price", sql`${t.totalPriceCents} >= 0`),
    index("appointments_org_starts_idx").on(t.organizationId, t.startsAt),
    index("appointments_barber_starts_idx").on(t.barberId, t.startsAt),
    index("appointments_customer_starts_idx").on(t.customerId, t.startsAt.desc()),
    index("appointments_pending_expires_idx").on(t.expiresAt).where(sql`${t.status} = 'pending'`),
  ],
);

// ---------------------------------------------------------------- assinatura (mínimo da Fase 1)
/**
 * Fase 1 cria apenas o trial (P-24, P-11). `plans`/`plan_prices` entram na fase de
 * assinatura; a FK `plan_price_id` será adicionada por migration nessa fase.
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    planPriceId: uuid("plan_price_id"),
    status: subscriptionStatus("status").notNull(),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    graceUntil: timestamp("grace_until", { withTimezone: true }),
    // Cobrança pelo Asaas (ADR-053).
    asaasCustomerId: text("asaas_customer_id"),
    asaasSubscriptionId: text("asaas_subscription_id"),
    /** Valor mensal atual em centavos e quantos profissionais ele cobre. */
    valueCents: integer("value_cents"),
    quantity: integer("quantity"),
    /** Vencimento da cobrança paga mais recente (evento atrasado não regride o estado). */
    paidThrough: date("paid_through"),
    nextDueDate: date("next_due_date"),
    pendingInvoiceUrl: text("pending_invoice_url"),
    createdAt,
    updatedAt,
  },
  (t) => [
    uniqueIndex("subscriptions_asaas_subscription_key").on(t.asaasSubscriptionId),
    check("subscriptions_value", sql`${t.valueCents} is null or ${t.valueCents} > 0`),
    uniqueIndex("subscriptions_one_current_per_org")
      .on(t.organizationId)
      .where(sql`${t.status} in ('trialing', 'active', 'past_due')`),
  ],
);

// ---------------------------------------------------------------- infraestrutura da aplicação
export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    organizationId: uuid("organization_id"),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").notNull().default({}),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    createdAt,
  },
  (t) => [
    index("outbox_events_pending_idx")
      .on(t.availableAt)
      .where(sql`${t.dispatchedAt} is null`),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    organizationId: uuid("organization_id"),
    actorUserId: uuid("actor_user_id"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    metadata: jsonb("metadata").notNull().default({}),
    ipHash: text("ip_hash"),
    createdAt,
  },
  (t) => [index("audit_logs_org_created_idx").on(t.organizationId, t.createdAt)],
);

/**
 * Horários (Fase 2, entrega 4; DATABASE §6.5). Faixas semanais em hora local do fuso da
 * barbearia; sobreposição no mesmo dia é recusada pelo banco (EXCLUDE em 0008).
 */
const minuteStep = (col: unknown) => sql`extract(second from ${col}) = 0 and extract(minute from ${col})::int % 5 = 0`;

export const businessHours = pgTable(
  "business_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    weekday: smallint("weekday").notNull(),
    opensAt: time("opens_at").notNull(),
    closesAt: time("closes_at").notNull(),
    createdAt,
  },
  (t) => [
    check("business_hours_weekday", sql`${t.weekday} between 0 and 6`),
    check("business_hours_order", sql`${t.opensAt} < ${t.closesAt}`),
    check("business_hours_step", sql`${minuteStep(t.opensAt)} and ${minuteStep(t.closesAt)}`),
    index("business_hours_org_idx").on(t.organizationId, t.weekday),
  ],
);

export const barberAvailability = pgTable(
  "barber_availability",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    barberId: uuid("barber_id").notNull(),
    weekday: smallint("weekday").notNull(),
    startsAt: time("starts_at").notNull(),
    endsAt: time("ends_at").notNull(),
    createdAt,
  },
  (t) => [
    foreignKey({ name: "barber_availability_barber_fk", columns: [t.barberId, t.organizationId], foreignColumns: [barbers.id, barbers.organizationId] }),
    check("barber_availability_weekday", sql`${t.weekday} between 0 and 6`),
    check("barber_availability_order", sql`${t.startsAt} < ${t.endsAt}`),
    check("barber_availability_step", sql`${minuteStep(t.startsAt)} and ${minuteStep(t.endsAt)}`),
    index("barber_availability_barber_idx").on(t.barberId, t.weekday),
    index("barber_availability_org_idx").on(t.organizationId),
  ],
);

/** Folgas, fechamentos e bloqueios: instantes reais (timestamptz). barber_id nulo = barbearia inteira. */
export const availabilityExceptions = pgTable(
  "availability_exceptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    barberId: uuid("barber_id"),
    kind: exceptionKind("kind").notNull().default("unavailable"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    allDay: boolean("all_day").notNull().default(false),
    reason: text("reason"),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    createdAt,
  },
  (t) => [
    foreignKey({ name: "availability_exceptions_barber_fk", columns: [t.barberId, t.organizationId], foreignColumns: [barbers.id, barbers.organizationId] }),
    check("availability_exceptions_order", sql`${t.startsAt} < ${t.endsAt}`),
    check("availability_exceptions_span", sql`${t.endsAt} - ${t.startsAt} <= interval '366 days'`),
    check("availability_exceptions_reason", sql`${t.reason} is null or char_length(${t.reason}) <= 120`),
    index("availability_exceptions_org_idx").on(t.organizationId, t.startsAt),
    index("availability_exceptions_barber_idx").on(t.barberId, t.startsAt),
  ],
);

/** Serviços de um agendamento, com o preço e a duração do momento (snapshot; P-07: em sequência). */
export const appointmentServices = pgTable(
  "appointment_services",
  {
    appointmentId: uuid("appointment_id").notNull(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    serviceId: uuid("service_id").notNull(),
    position: smallint("position").notNull(),
    serviceName: text("service_name").notNull(),
    durationMinutes: smallint("duration_minutes").notNull(),
    bufferAfterMinutes: smallint("buffer_after_minutes").notNull(),
    priceCents: integer("price_cents").notNull(),
    createdAt,
  },
  (t) => [
    primaryKey({ name: "appointment_services_pkey", columns: [t.appointmentId, t.position] }),
    foreignKey({ name: "appointment_services_appointment_fk", columns: [t.appointmentId, t.organizationId], foreignColumns: [appointments.id, appointments.organizationId] }),
    foreignKey({ name: "appointment_services_service_fk", columns: [t.serviceId, t.organizationId], foreignColumns: [services.id, services.organizationId] }),
    check("appointment_services_values", sql`${t.durationMinutes} > 0 and ${t.bufferAfterMinutes} >= 0 and ${t.priceCents} >= 0 and ${t.position} >= 0`),
    index("appointment_services_org_idx").on(t.organizationId),
    index("appointment_services_service_idx").on(t.serviceId),
  ],
);

/**
 * Idempotência do agendamento pelo cliente (DATABASE §8.3): a mesma chave do mesmo usuário na
 * mesma barbearia devolve o mesmo agendamento em vez de criar outro.
 */
export const bookingIdempotency = pgTable(
  "booking_idempotency",
  {
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    userId: uuid("user_id").notNull().references(() => users.id),
    key: text("key").notNull(),
    appointmentId: uuid("appointment_id").notNull(),
    createdAt,
  },
  (t) => [
    primaryKey({ name: "booking_idempotency_pkey", columns: [t.organizationId, t.userId, t.key] }),
    foreignKey({ name: "booking_idempotency_appointment_fk", columns: [t.appointmentId, t.organizationId], foreignColumns: [appointments.id, appointments.organizationId] }),
    check("booking_idempotency_key", sql`char_length(${t.key}) between 8 and 128`),
  ],
);

/**
 * Imagens pequenas (fotos de profissionais), guardadas no próprio banco enquanto o R2 não
 * está configurado (ADR-046). O app reduz para 512 px antes de enviar; a API limita o tamanho.
 */
export const mediaFiles = pgTable(
  "media_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id),
    contentType: text("content_type").notNull(),
    bytes: bytea("bytes").notNull(),
    sha256: text("sha256").notNull(),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    createdAt,
  },
  (t) => [
    check("media_files_type", sql`${t.contentType} in ('image/jpeg', 'image/png', 'image/webp')`),
    check("media_files_size", sql`octet_length(${t.bytes}) between 100 and 400000`),
    index("media_files_org_idx").on(t.organizationId),
  ],
);

/**
 * Lembretes enviados ao cliente (Fase 4, ADR-051): uma linha por agendamento e tipo. A chave
 * primária garante um lembrete só, mesmo com o worker reiniciando ou rodando duas vezes.
 * Só o worker escreve (BYPASSRLS); a API não lê.
 */
export const appointmentReminders = pgTable(
  "appointment_reminders",
  {
    appointmentId: uuid("appointment_id").notNull(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    kind: text("kind").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "appointment_reminders_pkey", columns: [t.appointmentId, t.kind] }),
    foreignKey({
      name: "appointment_reminders_appointment_fk",
      columns: [t.appointmentId, t.organizationId],
      foreignColumns: [appointments.id, appointments.organizationId],
    }),
    check("appointment_reminders_kind", sql`${t.kind} in ('24h', '2h')`),
    index("appointment_reminders_org_idx").on(t.organizationId),
  ],
);

/**
 * Aparelhos para push (Fase 4, ADR-052): token do serviço de push da Expo, da conta e do app.
 * Um token é de uma conta por vez (o aparelho troca de conta: app.claim_push_token). Escopo
 * `self` (RLS): cada pessoa só vê e apaga os próprios; o worker lê para enviar.
 */
export const pushTokens = pgTable(
  "push_tokens",
  {
    token: text("token").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    app: text("app").notNull(),
    platform: text("platform").notNull(),
    createdAt,
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("push_tokens_app", sql`${t.app} in ('gestao', 'cliente')`),
    check("push_tokens_platform", sql`${t.platform} in ('ios', 'android')`),
    check("push_tokens_format", sql`${t.token} ~ '^Expo(nent)?PushToken\\[[A-Za-z0-9_-]{10,200}\\]$'`),
    index("push_tokens_user_idx").on(t.userId, t.app),
  ],
);

/**
 * Eventos do Asaas recebidos pelo webhook (ADR-053). O id do evento é a chave: reentregas
 * (o Asaas entrega "ao menos uma vez") são ignoradas. A API só grava (app.billing_record_event);
 * o worker processa e marca `processed_at`.
 */
export const billingEvents = pgTable("billing_events", {
  eventId: text("event_id").primaryKey(),
  type: text("type").notNull(),
  payload: jsonb("payload").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
});

// ---------------------------------------------------------------- financeiro (Fase 5)

export const paymentMethod = pgEnum("payment_method", ["cash", "pix", "debit", "credit", "other"]);

/**
 * Recebimento de um atendimento no caixa (Fase 5, ADR-054). Valores em centavos: `gross` é o
 * total dos serviços, `amount` = gross − desconto (o que entra como faturamento), gorjeta à
 * parte (é do profissional). Estorno não apaga: marca `voided_at` com motivo. Um recebimento
 * válido por atendimento.
 */
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    appointmentId: uuid("appointment_id").notNull(),
    barberId: uuid("barber_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    method: paymentMethod("method").notNull(),
    grossCents: integer("gross_cents").notNull(),
    discountCents: integer("discount_cents").notNull().default(0),
    amountCents: integer("amount_cents").notNull(),
    tipCents: integer("tip_cents").notNull().default(0),
    note: text("note"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    receivedBy: uuid("received_by")
      .notNull()
      .references(() => users.id),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id),
    voidReason: text("void_reason"),
    createdAt,
  },
  (t) => [
    unique("payments_id_org_key").on(t.id, t.organizationId),
    foreignKey({ name: "payments_appointment_fk", columns: [t.appointmentId, t.organizationId], foreignColumns: [appointments.id, appointments.organizationId] }),
    foreignKey({ name: "payments_barber_fk", columns: [t.barberId, t.organizationId], foreignColumns: [barbers.id, barbers.organizationId] }),
    foreignKey({ name: "payments_customer_fk", columns: [t.customerId, t.organizationId], foreignColumns: [customers.id, customers.organizationId] }),
    check("payments_values", sql`${t.grossCents} >= 0 and ${t.discountCents} >= 0 and ${t.discountCents} <= ${t.grossCents} and ${t.amountCents} = ${t.grossCents} - ${t.discountCents} and ${t.tipCents} >= 0 and ${t.tipCents} <= 100000`),
    check("payments_void", sql`(${t.voidedAt} is null) = (${t.voidedBy} is null)`),
    uniqueIndex("payments_one_valid_per_appointment").on(t.appointmentId).where(sql`${t.voidedAt} is null`),
    index("payments_org_received_idx").on(t.organizationId, t.receivedAt),
  ],
);

/** Fechamento do caixa de um dia (ADR-054): o que o sistema esperava e o que foi contado. */
export const cashClosings = pgTable(
  "cash_closings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    date: date("date").notNull(),
    totals: jsonb("totals").notNull(),
    expectedCashCents: integer("expected_cash_cents").notNull(),
    countedCashCents: integer("counted_cash_cents").notNull(),
    note: text("note"),
    closedBy: uuid("closed_by")
      .notNull()
      .references(() => users.id),
    closedAt: timestamp("closed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("cash_closings_org_date_key").on(t.organizationId, t.date),
    check("cash_closings_counted", sql`${t.countedCashCents} >= 0`),
  ],
);
