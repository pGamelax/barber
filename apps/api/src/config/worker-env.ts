import { z } from "zod";

/** Configuração do processo worker. Usa a credencial barber_worker (DATABASE.md §2). */
const workerEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    DATABASE_URL: z.url(),
    DATABASE_POOL_MAX: z.coerce.number().int().positive().default(5),
    APP_NAME: z.string().default("Barber"),
    /** Sem chave em desenvolvimento: e-mails só aparecem no log. Obrigatória em produção. */
    RESEND_API_KEY: z.string().optional(),
    /** Remetente com domínio verificado no Resend, ex.: "Barber <nao-responda@clashdata.pro>". */
    EMAIL_FROM: z.string().optional(),
    TZ_MAINTENANCE: z.string().default("America/Sao_Paulo"),
    /** App do cliente na web: links dos e-mails de agendamento (Meus horários, marcar de novo). */
    CLIENT_PUBLIC_URL: z.url().default("http://localhost:8082"),
    /** Opcional: token de acesso da Expo, se o envio de push exigir (Access token no expo.dev). */
    EXPO_ACCESS_TOKEN: z.string().optional(),
    /** Assinatura (ADR-053): o worker atualiza o valor no Asaas quando muda o número de profissionais. */
    ASAAS_API_KEY: z.string().optional(),
    ASAAS_ENV: z.enum(["sandbox", "production"]).default("sandbox"),
    BILLING_BASE_CENTS: z.coerce.number().int().positive().optional(),
    BILLING_PER_BARBER_CENTS: z.coerce.number().int().min(0).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && !env.RESEND_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_API_KEY"],
        message: "obrigatória em produção",
      });
    }
    if (env.RESEND_API_KEY && !env.EMAIL_FROM) {
      ctx.addIssue({
        code: "custom",
        path: ["EMAIL_FROM"],
        message: "obrigatória quando RESEND_API_KEY está definida",
      });
    }
  });

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function loadWorkerEnv(
  source: NodeJS.ProcessEnv = process.env,
): WorkerEnv {
  const parsed = workerEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Configuração inválida do worker:\n${issues}`);
  }
  return parsed.data;
}
