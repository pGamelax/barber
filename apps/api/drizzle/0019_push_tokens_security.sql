-- =============================================================================
-- 0019 — Aparelhos para push (ADR-052): escopo self, troca de conta pelo aparelho
-- =============================================================================

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.push_tokens FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Cada pessoa só vê, atualiza e apaga os próprios aparelhos.
CREATE POLICY self_own ON public.push_tokens FOR ALL TO barber_app
  USING      (app.current_scope() = 'self' AND user_id = app.current_user_id())
  WITH CHECK (app.current_scope() = 'self' AND user_id = app.current_user_id());
--> statement-breakpoint
GRANT SELECT, UPDATE, DELETE ON public.push_tokens TO barber_app;
--> statement-breakpoint
GRANT SELECT, DELETE ON public.push_tokens TO barber_worker;
--> statement-breakpoint

-- Registrar o aparelho: quem tem o token (está com o aparelho) passa a ser o dono dele, mesmo
-- que antes fosse de outra conta (troca de conta no mesmo celular). Só no escopo self.
CREATE FUNCTION app.claim_push_token(p_token text, p_app text, p_platform text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE uid uuid := app.current_user_id();
BEGIN
  IF app.current_scope() <> 'self' OR uid IS NULL THEN
    RAISE EXCEPTION 'claim_push_token: escopo self obrigatório' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.push_tokens (token, user_id, app, platform)
  VALUES (p_token, uid, p_app, p_platform)
  ON CONFLICT (token) DO UPDATE
    SET user_id = EXCLUDED.user_id, app = EXCLUDED.app, platform = EXCLUDED.platform, last_seen_at = now();
END
$$;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.push_tokens TO barber_definer;
--> statement-breakpoint
ALTER FUNCTION app.claim_push_token(text, text, text) OWNER TO barber_definer;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.claim_push_token(text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.claim_push_token(text, text, text) TO barber_app;
