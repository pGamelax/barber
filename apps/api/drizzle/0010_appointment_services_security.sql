-- =============================================================================
-- 0010 — Serviços do agendamento: RLS e grants (Fase 3, entrega 1)
-- =============================================================================

ALTER TABLE public.appointment_services ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.appointment_services FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.appointment_services FOR ALL TO barber_app
  USING      (app.current_scope() = 'tenant' AND organization_id = app.current_org_id())
  WITH CHECK (app.current_scope() = 'tenant' AND organization_id = app.current_org_id());
--> statement-breakpoint
CREATE POLICY admin_read ON public.appointment_services FOR SELECT TO barber_app
  USING (app.current_scope() = 'admin');
--> statement-breakpoint
-- O cliente lê os serviços dos próprios agendamentos (mesma regra de appointments.customer_own).
CREATE POLICY customer_own ON public.appointment_services FOR SELECT TO barber_app
  USING (app.current_scope() = 'customer' AND appointment_id IN (
    SELECT id FROM public.appointments WHERE customer_id IN (SELECT app.current_customer_ids())
  ));
--> statement-breakpoint
CREATE TRIGGER appointment_services_org_immutable BEFORE UPDATE OF organization_id ON public.appointment_services
  FOR EACH ROW EXECUTE FUNCTION app.prevent_org_change();
--> statement-breakpoint
-- Snapshot: gravado uma vez com o agendamento; não é alterado nem apagado (histórico).
GRANT SELECT, INSERT ON public.appointment_services TO barber_app;
--> statement-breakpoint
GRANT SELECT ON public.appointment_services TO barber_worker;
