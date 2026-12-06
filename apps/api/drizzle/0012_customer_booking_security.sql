-- =============================================================================
-- 0012 — Agendamento pelo cliente (Fase 3, entrega 2): leitura pública da agenda
-- sem expor quem agendou, idempotência e leitura do cliente nos próprios agendamentos.
-- =============================================================================

ALTER TABLE public.booking_idempotency ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.booking_idempotency FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.booking_idempotency FOR ALL TO barber_app
  USING      (app.current_scope() = 'tenant' AND organization_id = app.current_org_id())
  WITH CHECK (app.current_scope() = 'tenant' AND organization_id = app.current_org_id());
--> statement-breakpoint
CREATE TRIGGER booking_idempotency_org_immutable BEFORE UPDATE OF organization_id ON public.booking_idempotency
  FOR EACH ROW EXECUTE FUNCTION app.prevent_org_change();
--> statement-breakpoint
GRANT SELECT, INSERT ON public.booking_idempotency TO barber_app;
--> statement-breakpoint

-- A jornada dos profissionais é pública nas barbearias publicadas (a página mostra os horários livres).
CREATE POLICY public_read ON public.barber_availability FOR SELECT TO barber_app
  USING (app.current_scope() = 'public' AND organization_id IN (SELECT app.published_org_ids()));
--> statement-breakpoint

-- Horários ocupados de uma barbearia publicada: só intervalos, sem cliente, serviço, valor
-- ou motivo. barber_id nulo = barbearia inteira fechada.
CREATE FUNCTION app.public_busy(p_org uuid, p_from timestamptz, p_to timestamptz)
RETURNS TABLE (barber_id uuid, starts_at timestamptz, ends_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT a.barber_id, a.starts_at, a.blocked_until
  FROM public.appointments a
  WHERE a.organization_id = p_org
    AND p_org IN (SELECT app.published_org_ids())
    AND a.status IN ('pending', 'confirmed', 'completed')
    AND a.starts_at < p_to AND a.blocked_until > p_from
  UNION ALL
  SELECT e.barber_id, e.starts_at, e.ends_at
  FROM public.availability_exceptions e
  WHERE e.organization_id = p_org
    AND p_org IN (SELECT app.published_org_ids())
    AND e.kind = 'unavailable'
    AND e.starts_at < p_to AND e.ends_at > p_from
    AND (p_to - p_from) <= interval '8 days'
$$;
--> statement-breakpoint
ALTER FUNCTION app.public_busy(uuid, timestamptz, timestamptz) OWNER TO barber_definer;
--> statement-breakpoint
GRANT SELECT ON public.appointments, public.availability_exceptions TO barber_definer;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.public_busy(uuid, timestamptz, timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.public_busy(uuid, timestamptz, timestamptz) TO barber_app;
--> statement-breakpoint

-- Barbearias onde a pessoa logada é cliente (para "Meus horários" mostrar nomes).
CREATE FUNCTION app.current_customer_org_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT DISTINCT c.organization_id FROM public.customers c
  WHERE c.user_id = app.current_user_id() AND app.current_user_id() IS NOT NULL
$$;
--> statement-breakpoint
ALTER FUNCTION app.current_customer_org_ids() OWNER TO barber_definer;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.current_customer_org_ids() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.current_customer_org_ids() TO barber_app;
--> statement-breakpoint
CREATE POLICY customer_read ON public.organizations FOR SELECT TO barber_app
  USING (app.current_scope() = 'customer' AND id IN (SELECT app.current_customer_org_ids()));
--> statement-breakpoint
CREATE POLICY customer_read ON public.barbers FOR SELECT TO barber_app
  USING (app.current_scope() = 'customer' AND organization_id IN (SELECT app.current_customer_org_ids()));
