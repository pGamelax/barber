/**
 * Acesso pela assinatura (P-12, ADR-053), igual à regra de `app.published_org_ids()`:
 * teste grátis no prazo, ativa, ou atrasada ainda na carência. Fora disso: página fora do ar e
 * painel só leitura (dados preservados).
 */
export function subscriptionAccess(
  s: { status: string; trialEndsAt: Date | null; graceUntil: Date | null } | undefined,
  now = Date.now(),
): "ok" | "blocked" {
  if (!s) return "blocked";
  if (s.status === "active") return "ok";
  if (s.status === "trialing" && s.trialEndsAt && s.trialEndsAt.getTime() > now) return "ok";
  if (s.status === "past_due" && s.graceUntil && s.graceUntil.getTime() > now) return "ok";
  return "blocked";
}

/** Valor mensal: base + por profissional ativo (mínimo 1). */
export function priceOf(cfg: { baseCents: number; perBarberCents: number }, activeBarbers: number) {
  const barbers = Math.max(1, activeBarbers);
  return { baseCents: cfg.baseCents, perBarberCents: cfg.perBarberCents, barbers, totalCents: cfg.baseCents + cfg.perBarberCents * barbers };
}

export const describe = (barbers: number) => `Barber · ${barbers} ${barbers === 1 ? "profissional" : "profissionais"}`;
