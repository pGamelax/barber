-- =============================================================================
-- 0008 — Horários: RLS, grants e "nada de faixas sobrepostas" (Fase 2, entrega 4)
-- =============================================================================

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['business_hours', 'barber_availability', 'availability_exceptions']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$
      CREATE POLICY tenant_isolation ON public.%I FOR ALL TO barber_app
      USING      (app.current_scope() = 'tenant' AND organization_id = app.current_org_id())
      WITH CHECK (app.current_scope() = 'tenant' AND organization_id = app.current_org_id())
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY admin_read ON public.%I FOR SELECT TO barber_app
      USING (app.current_scope() = 'admin')
    $p$, t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OF organization_id ON public.%I FOR EACH ROW EXECUTE FUNCTION app.prevent_org_change()', t || '_org_immutable', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- A página pública mostra o horário de funcionamento das barbearias publicadas.
CREATE POLICY public_read ON public.business_hours FOR SELECT TO barber_app
  USING (app.current_scope() = 'public' AND organization_id IN (SELECT app.published_org_ids()));
--> statement-breakpoint

-- Faixas semanais do mesmo dia não se sobrepõem (encostar é permitido: 9–12 e 12–13).
-- A data fixa só transforma a hora em instante comparável; '[)' deixa as pontas se tocarem.
ALTER TABLE public.business_hours ADD CONSTRAINT business_hours_no_overlap EXCLUDE USING gist (
  organization_id WITH =,
  weekday WITH =,
  tsrange('2000-01-01'::date + opens_at, '2000-01-01'::date + closes_at, '[)') WITH &&
);
--> statement-breakpoint
ALTER TABLE public.barber_availability ADD CONSTRAINT barber_availability_no_overlap EXCLUDE USING gist (
  barber_id WITH =,
  weekday WITH =,
  tsrange('2000-01-01'::date + starts_at, '2000-01-01'::date + ends_at, '[)') WITH &&
);
--> statement-breakpoint

-- Substituir a semana inteira = apagar e inserir (configuração, não histórico de negócio).
GRANT SELECT, INSERT, DELETE ON public.business_hours, public.barber_availability, public.availability_exceptions TO barber_app;
--> statement-breakpoint
GRANT SELECT ON public.business_hours, public.barber_availability, public.availability_exceptions TO barber_worker;
