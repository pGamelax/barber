-- =============================================================================
-- 0023 — Caixa (ADR-054): RLS por barbearia, sem DELETE (estorno marca, não apaga)
-- =============================================================================

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.payments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.payments FOR ALL TO barber_app
  USING      (app.current_scope() = 'tenant' AND organization_id = app.current_org_id())
  WITH CHECK (app.current_scope() = 'tenant' AND organization_id = app.current_org_id());
--> statement-breakpoint
CREATE TRIGGER payments_org_immutable BEFORE UPDATE OF organization_id ON public.payments
  FOR EACH ROW EXECUTE FUNCTION app.prevent_org_change();
--> statement-breakpoint
ALTER TABLE public.cash_closings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.cash_closings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.cash_closings FOR ALL TO barber_app
  USING      (app.current_scope() = 'tenant' AND organization_id = app.current_org_id())
  WITH CHECK (app.current_scope() = 'tenant' AND organization_id = app.current_org_id());
--> statement-breakpoint
CREATE TRIGGER cash_closings_org_immutable BEFORE UPDATE OF organization_id ON public.cash_closings
  FOR EACH ROW EXECUTE FUNCTION app.prevent_org_change();
--> statement-breakpoint
-- Sem DELETE (DATABASE.md §1.8): estorno e novo fechamento atualizam, com auditoria.
GRANT SELECT, INSERT, UPDATE ON public.payments, public.cash_closings TO barber_app;
--> statement-breakpoint
GRANT SELECT ON public.payments, public.cash_closings TO barber_worker;
