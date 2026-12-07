import type { Queue } from "pg-boss";

/**
 * Filas do worker (ARCHITECTURE §7, ADR-028). Criadas pelo migrator em `pnpm db:migrate`;
 * o worker só lê e escreve nelas (sem permissão de criar objetos no banco).
 * Fila nova = acrescentar aqui e rodar as migrations.
 */
export const QUEUES = {
  email: {
    name: "email",
    options: {
      retryLimit: 6,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 60,
    },
  },
  /** Push no celular (ADR-052): envio pelo serviço da Expo. */
  push: {
    name: "push",
    options: { retryLimit: 5, retryDelay: 30, retryBackoff: true, expireInSeconds: 60 },
  },
  /** Assinatura (ADR-053): eventos do webhook do Asaas e atualização diária do valor. */
  billing: {
    name: "billing",
    options: { retryLimit: 8, retryDelay: 60, retryBackoff: true, expireInSeconds: 120 },
  },
  billingSync: {
    name: "billing-sync",
    options: { retryLimit: 2, retryDelay: 600, expireInSeconds: 900 },
  },
  /** Lembretes ao cliente (ADR-051): varredura a cada 5 min. */
  reminders: {
    name: "reminders",
    options: { retryLimit: 2, retryDelay: 60, expireInSeconds: 120 },
  },
  maintenance: {
    name: "maintenance",
    options: { retryLimit: 2, retryDelay: 300, expireInSeconds: 600 },
  },
} as const satisfies Record<
  string,
  { name: string; options: Omit<Queue, "name"> }
>;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES]["name"];

/** Tipo de evento do outbox → fila que o processa. Eventos sem fila são só registro (marcados como despachados). */
export const EVENT_ROUTES: Record<string, QueueName | undefined> = {
  "email.send": "email",
  "push.send": "push",
  "billing.asaas_event": "billing",
  "organization.created": undefined,
};

export const PGBOSS_SCHEMA = "pgboss";
