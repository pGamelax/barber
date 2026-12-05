-- =============================================================================
-- 0002 — Segurança e invariantes (ADR-005, ADR-021; DATABASE.md §2–3, §6.7, §8.4)
--
-- Papéis (criados em infra/postgres/init, fora das migrations, pois exigem superusuário):
--   barber_migrator  dono do banco e das tabelas; só roda migrations
--   barber_app       API — NOSUPERUSER NOBYPASSRLS
--   barber_worker    worker — BYPASSRLS, grants mínimos
--   barber_definer   NOLOGIN BYPASSRLS — dono das funções SECURITY DEFINER usadas pela RLS
--
-- Contexto por transação (definido pela API em withDbContext com set_config(..., true)):
--   app.user_id · app.org_id · app.scope ('tenant' | 'self' | 'customer' | 'public' | 'admin')
-- Sem contexto, todas as policies falham fechadas: zero linhas.
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS app;
--> statement-breakpoint
REVOKE ALL ON SCHEMA app FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO barber_app, barber_worker;
--> statement-breakpoint
-- barber_definer (NOLOGIN) precisa de CREATE no schema para ser dono das funções SECURITY DEFINER.
GRANT USAGE, CREATE ON SCHEMA app TO barber_definer;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO barber_app, barber_worker, barber_definer;
--> statement-breakpoint

-- ---------------------------------------------------------------- funções de contexto
CREATE FUNCTION app.current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION app.current_org_id() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION app.current_scope() RETURNS text
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.scope', true), '') $$;
--> statement-breakpoint

-- Funções que precisam enxergar linhas fora do contexto atual: SECURITY DEFINER,
-- donas = barber_definer (BYPASSRLS), search_path fixo.
CREATE FUNCTION app.current_customer_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT c.id FROM public.customers c
  WHERE c.user_id = app.current_user_id() AND app.current_user_id() IS NOT NULL
$$;
--> statement-breakpoint
CREATE FUNCTION app.current_member_org_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT m.organization_id FROM public.organization_members m
  WHERE m.user_id = app.current_user_id() AND m.status = 'active' AND app.current_user_id() IS NOT NULL
$$;
--> statement-breakpoint
-- Organizações visíveis publicamente: ativas, publicadas e com assinatura válida
-- (trial/ativa/inadimplente em carência). Regra completa de carência: P-12, fase de assinatura.
CREATE FUNCTION app.published_org_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT o.id FROM public.organizations o
  WHERE o.status = 'active' AND o.is_published
    AND EXISTS (
      SELECT 1 FROM public.subscriptions s
      WHERE s.organization_id = o.id
        AND (
          (s.status = 'trialing' AND s.trial_ends_at > now())
          OR s.status = 'active'
          OR (s.status = 'past_due' AND s.grace_until > now())
        )
    )
$$;
--> statement-breakpoint
GRANT SELECT ON public.customers, public.organization_members, public.organizations, public.subscriptions TO barber_definer;
--> statement-breakpoint
ALTER FUNCTION app.current_customer_ids() OWNER TO barber_definer;
--> statement-breakpoint
ALTER FUNCTION app.current_member_org_ids() OWNER TO barber_definer;
--> statement-breakpoint
ALTER FUNCTION app.published_org_ids() OWNER TO barber_definer;
--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO barber_app, barber_worker, barber_definer;
--> statement-breakpoint

-- ---------------------------------------------------------------- grants da API (barber_app)
-- Better Auth: CRUD completo nas próprias tabelas.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.users, public.sessions, public.accounts, public.verifications, public.two_factors TO barber_app;
--> statement-breakpoint
GRANT SELECT ON public.platform_admins TO barber_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.organizations, public.organization_members, public.barbers, public.services, public.customers, public.appointments, public.subscriptions TO barber_app;
--> statement-breakpoint
-- Sem DELETE em tabelas de negócio (DATABASE.md §1.8): desativar por status/is_active.
GRANT INSERT ON public.outbox_events TO barber_app;
--> statement-breakpoint
-- Só INSERT: audit_logs não tem RLS; leitura (P-23) entrará com policy própria.
GRANT INSERT ON public.audit_logs TO barber_app;
--> statement-breakpoint

-- ---------------------------------------------------------------- grants do worker (barber_worker)
GRANT SELECT, UPDATE ON public.outbox_events TO barber_worker;
--> statement-breakpoint
GRANT SELECT ON public.organizations, public.organization_members, public.barbers, public.services, public.customers, public.subscriptions, public.users TO barber_worker;
--> statement-breakpoint
GRANT SELECT, UPDATE ON public.appointments TO barber_worker;
--> statement-breakpoint
GRANT INSERT ON public.audit_logs, public.outbox_events TO barber_worker;
--> statement-breakpoint

-- ---------------------------------------------------------------- RLS: habilitar e forçar nas tabelas de tenant
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organizations','organization_members','barbers','services','customers','appointments','subscriptions']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- Isolamento da equipe: escopo 'tenant' + organization_id = organização da rota.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organization_members','barbers','services','customers','appointments','subscriptions']
  LOOP
    EXECUTE format($p$
      CREATE POLICY tenant_isolation ON public.%I FOR ALL TO barber_app
      USING      (app.current_scope() = 'tenant' AND organization_id = app.current_org_id())
      WITH CHECK (app.current_scope() = 'tenant' AND organization_id = app.current_org_id())
    $p$, t);
    EXECUTE format($p$
      CREATE POLICY admin_read ON public.%I FOR SELECT TO barber_app
      USING (app.current_scope() = 'admin')
    $p$, t);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.organizations FOR ALL TO barber_app
  USING      (app.current_scope() = 'tenant' AND id = app.current_org_id())
  WITH CHECK (app.current_scope() = 'tenant' AND id = app.current_org_id());
--> statement-breakpoint
CREATE POLICY admin_read ON public.organizations FOR SELECT TO barber_app
  USING (app.current_scope() = 'admin');
--> statement-breakpoint

-- Escopo 'self': o usuário lista os próprios vínculos e as organizações em que atua (seletor de contexto).
CREATE POLICY self_read ON public.organization_members FOR SELECT TO barber_app
  USING (app.current_scope() = 'self' AND user_id = app.current_user_id());
--> statement-breakpoint
CREATE POLICY self_read ON public.organizations FOR SELECT TO barber_app
  USING (app.current_scope() = 'self' AND id IN (SELECT app.current_member_org_ids()));
--> statement-breakpoint

-- Escopo 'customer': o cliente lê os próprios agendamentos (nunca a tabela customers, que tem notas internas).
CREATE POLICY customer_own ON public.appointments FOR SELECT TO barber_app
  USING (app.current_scope() = 'customer' AND customer_id IN (SELECT app.current_customer_ids()));
--> statement-breakpoint

-- Escopo 'public': somente leitura de organizações publicadas e operacionais.
-- As colunas expostas são controladas pelos schemas de resposta da API.
CREATE POLICY public_read ON public.organizations FOR SELECT TO barber_app
  USING (app.current_scope() = 'public' AND id IN (SELECT app.published_org_ids()));
--> statement-breakpoint
CREATE POLICY public_read ON public.barbers FOR SELECT TO barber_app
  USING (app.current_scope() = 'public' AND is_active AND organization_id IN (SELECT app.published_org_ids()));
--> statement-breakpoint
CREATE POLICY public_read ON public.services FOR SELECT TO barber_app
  USING (app.current_scope() = 'public' AND is_active AND organization_id IN (SELECT app.published_org_ids()));
--> statement-breakpoint

-- ---------------------------------------------------------------- agenda: nenhuma sobreposição (ADR-005)
ALTER TABLE public.appointments ADD CONSTRAINT appointments_no_overlap EXCLUDE USING gist (
  barber_id WITH =,
  tstzrange(starts_at, blocked_until, '[)') WITH &&
) WHERE (status IN ('pending', 'confirmed', 'completed'));
--> statement-breakpoint

-- ---------------------------------------------------------------- triggers de defesa
-- organization_id é imutável em todas as tabelas de tenant.
CREATE FUNCTION app.prevent_org_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'organization_id is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organization_members','barbers','services','customers','appointments','subscriptions']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OF organization_id ON public.%I FOR EACH ROW EXECUTE FUNCTION app.prevent_org_change()', t || '_org_immutable', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- Fuso horário da organização precisa ser um nome IANA válido.
CREATE FUNCTION app.validate_org_timezone() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = NEW.timezone) THEN
    RAISE EXCEPTION 'invalid timezone: %', NEW.timezone USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER organizations_timezone_valid BEFORE INSERT OR UPDATE OF timezone ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION app.validate_org_timezone();
--> statement-breakpoint

-- Uma organização nunca fica sem proprietário ativo.
CREATE FUNCTION app.protect_last_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.role = 'owner' AND OLD.status = 'active'
     AND NOT (NEW.role = 'owner' AND NEW.status = 'active')
     AND NOT EXISTS (
       SELECT 1 FROM public.organization_members m
       WHERE m.organization_id = OLD.organization_id AND m.id <> OLD.id
         AND m.role = 'owner' AND m.status = 'active'
     ) THEN
    RAISE EXCEPTION 'organization must keep at least one active owner' USING ERRCODE = 'check_violation', HINT = 'LAST_OWNER';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION app.protect_last_owner() OWNER TO barber_definer;
--> statement-breakpoint
CREATE TRIGGER organization_members_last_owner BEFORE UPDATE OF role, status ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION app.protect_last_owner();
--> statement-breakpoint

-- Transições de estado do agendamento (DATABASE.md §8.4). Quem pode fazer cada transição
-- é regra da API; aqui o banco só garante que a transição em si é válida.
CREATE FUNCTION app.validate_appointment_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF NOT (
       (OLD.status = 'pending'   AND NEW.status IN ('confirmed', 'cancelled'))
    OR (OLD.status = 'confirmed' AND NEW.status IN ('cancelled', 'completed', 'no_show'))
  ) THEN
    RAISE EXCEPTION 'invalid appointment transition % -> %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', HINT = 'INVALID_TRANSITION';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER appointments_status_transition BEFORE UPDATE OF status ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION app.validate_appointment_transition();
--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO barber_app, barber_worker, barber_definer;
