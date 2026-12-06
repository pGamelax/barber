import { z } from "zod";

/**
 * Variáveis de ambiente validadas na inicialização: o processo não sobe com configuração inválida.
 * Cada processo usa a própria credencial de banco (DATABASE.md §2).
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3333),
  HOST: z.string().default("0.0.0.0"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /** API: papel barber_app (NOBYPASSRLS). */
  DATABASE_URL: z.url(),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  /** URL pública da API (Better Auth usa para callbacks e cookies). */
  API_PUBLIC_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET precisa de 32+ caracteres"),
  /** Origens permitidas (CORS e Better Auth), separadas por vírgula. Inclui o esquema do app mobile. */
  TRUSTED_ORIGINS: z
    .string()
    .default("")
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  /** Exige verificação de e-mail para login (desligado só em testes até o envio de e-mail existir). */
  REQUIRE_EMAIL_VERIFICATION: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  TRIAL_DAYS: z.coerce.number().int().positive().default(14),
  /** Endereço do app no navegador, usado nos links de convite (ex.: https://painel.seudominio.com). */
  APP_PUBLIC_URL: z.url().default("http://localhost:8081"),
  /** Endereço do app do cliente na web; o link compartilhado (/s/:slug) leva para <CLIENT_PUBLIC_URL>/b/<slug>. */
  CLIENT_PUBLIC_URL: z.url().default("http://localhost:8082"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  APPLE_CLIENT_ID: z.string().optional(),
  APPLE_CLIENT_SECRET: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Configuração inválida:\n${issues}`);
  }
  return parsed.data;
}
