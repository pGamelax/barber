-- =============================================================================
-- 0021 — Assinatura pelo Asaas (ADR-053): eventos do webhook e permissões do worker
-- =============================================================================

ALTER TABLE public.billing_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.billing_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A API não lê nem grava direto: só pela função abaixo. O worker (BYPASSRLS) processa.
GRANT SELECT, UPDATE ON public.billing_events TO barber_worker;
--> statement-breakpoint
GRANT UPDATE ON public.subscriptions TO barber_worker;
--> statement-breakpoint

-- Webhook do Asaas: grava o evento uma vez só (chave = id do evento) e, se for novo, agenda o
-- processamento no outbox na mesma transação. Devolve true se era novo.
CREATE FUNCTION app.billing_record_event(p_id text, p_type text, p_payload jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE inserted boolean;
BEGIN
  IF p_id IS NULL OR length(p_id) = 0 OR length(p_id) > 120 OR p_type IS NULL OR length(p_type) > 80 THEN
    RAISE EXCEPTION 'billing_record_event: evento inválido' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.billing_events (event_id, type, payload) VALUES (p_id, p_type, p_payload)
  ON CONFLICT (event_id) DO NOTHING;
  inserted := FOUND;
  IF inserted THEN
    INSERT INTO public.outbox_events (event_type, payload) VALUES ('billing.asaas_event', jsonb_build_object('billingEventId', p_id));
  END IF;
  RETURN inserted;
END
$$;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.billing_events TO barber_definer;
--> statement-breakpoint
GRANT INSERT ON public.outbox_events TO barber_definer;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE public.outbox_events_id_seq TO barber_definer;
--> statement-breakpoint
ALTER FUNCTION app.billing_record_event(text, text, jsonb) OWNER TO barber_definer;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.billing_record_event(text, text, jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.billing_record_event(text, text, jsonb) TO barber_app;
