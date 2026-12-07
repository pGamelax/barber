-- =============================================================================
-- 0017 — Lembretes (ADR-051): RLS forçada; só o worker (BYPASSRLS) lê e grava
-- =============================================================================

ALTER TABLE public.appointment_reminders ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.appointment_reminders FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A API (barber_app) não precisa desta tabela: sem grant e sem policy, nem lê nem grava.
CREATE TRIGGER appointment_reminders_org_immutable BEFORE UPDATE OF organization_id ON public.appointment_reminders
  FOR EACH ROW EXECUTE FUNCTION app.prevent_org_change();
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.appointment_reminders TO barber_worker;
