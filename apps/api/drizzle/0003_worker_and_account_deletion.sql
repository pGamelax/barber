-- =============================================================================
-- 0003 — Worker (limpeza) e exclusão de conta (LGPD, P-31)
-- =============================================================================

-- Manutenção diária do worker: outbox despachado antigo, sessões e verificações vencidas.
GRANT DELETE ON public.outbox_events TO barber_worker;
--> statement-breakpoint
GRANT SELECT, DELETE ON public.sessions, public.verifications TO barber_worker;
--> statement-breakpoint

-- -----------------------------------------------------------------------------
-- app.delete_my_account(): exclui a conta do usuário do contexto atual (app.user_id).
--
-- Regras (P-31):
--  1. Só age sobre o próprio usuário (app.current_user_id()); não recebe id como parâmetro.
--  2. Bloqueia se o usuário é o único proprietário ativo de alguma barbearia
--     (precisa transferir a propriedade antes) → HINT 'OWNS_ORGANIZATION'.
--  3. Vínculos com barbearias são desativados; perfis profissionais (barbers) ficam,
--     mas sem ligação com a conta.
--  4. Registros de cliente nas barbearias perdem nome, contato e notas: o histórico de
--     agendamentos (valores, datas) é mantido sem dados pessoais.
--  5. Credenciais, sessões e 2FA são apagados; o usuário é anonimizado (a linha fica
--     porque agendamentos e auditoria a referenciam).
-- SECURITY DEFINER (dono: barber_definer, BYPASSRLS) porque atravessa organizações.
-- -----------------------------------------------------------------------------
CREATE FUNCTION app.delete_my_account() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid uuid := app.current_user_id();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'no user in context' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.user_id = uid AND m.role = 'owner' AND m.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM public.organization_members o
        WHERE o.organization_id = m.organization_id AND o.user_id <> uid
          AND o.role = 'owner' AND o.status = 'active'
      )
  ) THEN
    RAISE EXCEPTION 'user is the only owner of an organization'
      USING ERRCODE = 'check_violation', HINT = 'OWNS_ORGANIZATION';
  END IF;

  UPDATE public.organization_members SET status = 'disabled', updated_at = now()
   WHERE user_id = uid AND status <> 'disabled';

  UPDATE public.barbers SET user_id = NULL, updated_at = now() WHERE user_id = uid;

  UPDATE public.customers
     SET user_id = NULL, full_name = 'Cliente removido', phone = NULL, email = NULL,
         internal_notes = NULL, updated_at = now()
   WHERE user_id = uid;

  DELETE FROM public.platform_admins WHERE user_id = uid;
  DELETE FROM public.sessions WHERE user_id = uid;
  DELETE FROM public.accounts WHERE user_id = uid;
  DELETE FROM public.two_factors WHERE user_id = uid;

  UPDATE public.users
     SET name = 'Conta excluída',
         email = 'deleted-' || uid::text || '@deleted.invalid',
         email_verified = false, image = NULL, phone = NULL,
         two_factor_enabled = false, deleted_at = now(), updated_at = now()
   WHERE id = uid;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id)
  VALUES (uid, 'account.delete', 'user', uid::text);
END $$;
--> statement-breakpoint
GRANT SELECT, UPDATE ON public.organization_members, public.barbers, public.customers, public.users TO barber_definer;
--> statement-breakpoint
GRANT SELECT, DELETE ON public.platform_admins, public.sessions, public.accounts, public.two_factors TO barber_definer;
--> statement-breakpoint
GRANT INSERT ON public.audit_logs TO barber_definer;
--> statement-breakpoint
ALTER FUNCTION app.delete_my_account() OWNER TO barber_definer;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.delete_my_account() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.delete_my_account() TO barber_app;
