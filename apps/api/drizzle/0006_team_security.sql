-- =============================================================================
-- 0006 — Equipe: RLS, grants e funções de convite (Fase 2, entrega 3)
-- =============================================================================

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organization_invitations', 'barber_services']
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
-- Público lê quais serviços cada profissional faz (página de agendamento), só de barbearias publicadas.
CREATE POLICY public_read ON public.barber_services FOR SELECT TO barber_app
  USING (app.current_scope() = 'public' AND organization_id IN (SELECT app.published_org_ids()));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.organization_invitations TO barber_app;
--> statement-breakpoint
-- Tabela de ligação: substituir o conjunto de serviços exige DELETE (não é histórico de negócio).
GRANT SELECT, INSERT, DELETE ON public.barber_services TO barber_app;
--> statement-breakpoint
GRANT SELECT ON public.organization_invitations, public.barber_services TO barber_worker;
--> statement-breakpoint

-- -----------------------------------------------------------------------------
-- Prévia do convite para a tela de aceite. Recebe o HASH do token (a API nunca guarda o token).
-- Não revela nada além do necessário para a pessoa decidir.
-- -----------------------------------------------------------------------------
CREATE FUNCTION app.invitation_preview(p_token_hash text)
RETURNS TABLE (organization_id uuid, organization_name text, role org_role, email text, inviter_name text, expires_at timestamptz, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT i.organization_id, o.name, i.role, i.email::text, u.name, i.expires_at,
         CASE
           WHEN i.revoked_at IS NOT NULL THEN 'revoked'
           WHEN i.accepted_at IS NOT NULL THEN 'accepted'
           WHEN i.expires_at <= now() THEN 'expired'
           ELSE 'pending'
         END
    FROM public.organization_invitations i
    JOIN public.organizations o ON o.id = i.organization_id
    JOIN public.users u ON u.id = i.invited_by
   WHERE i.token_hash = p_token_hash AND app.current_user_id() IS NOT NULL
$$;
--> statement-breakpoint

-- -----------------------------------------------------------------------------
-- Aceite do convite pelo usuário do contexto (app.user_id). Tudo numa transação:
--  1. convite existe, não foi usado nem revogado, não expirou (uso único: FOR UPDATE);
--  2. o e-mail da conta é o do convite E está verificado (ninguém aceita convite alheio
--     criando conta com o e-mail de outra pessoa);
--  3. cria ou reativa o vínculo com a função do convite (nunca rebaixa um proprietário);
--  4. barbeiro: liga ao perfil indicado no convite ou cria um perfil novo;
--  5. marca como aceito e registra na auditoria.
-- Erros com HINT estável, convertidos em códigos pela API.
-- -----------------------------------------------------------------------------
CREATE FUNCTION app.accept_invitation(p_token_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  uid uuid := app.current_user_id();
  inv public.organization_invitations%ROWTYPE;
  usr public.users%ROWTYPE;
  member public.organization_members%ROWTYPE;
  own_barber uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'no user in context' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO inv FROM public.organization_invitations WHERE token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invitation not found' USING ERRCODE = 'check_violation', HINT = 'INVITE_INVALID';
  END IF;
  IF inv.revoked_at IS NOT NULL OR inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'invitation already used' USING ERRCODE = 'check_violation', HINT = 'INVITE_USED';
  END IF;
  IF inv.expires_at <= now() THEN
    RAISE EXCEPTION 'invitation expired' USING ERRCODE = 'check_violation', HINT = 'INVITE_EXPIRED';
  END IF;

  SELECT * INTO usr FROM public.users WHERE id = uid AND deleted_at IS NULL;
  IF NOT FOUND OR lower(usr.email) <> lower(inv.email) OR NOT usr.email_verified THEN
    RAISE EXCEPTION 'invitation email mismatch' USING ERRCODE = 'check_violation', HINT = 'INVITE_EMAIL_MISMATCH';
  END IF;

  SELECT * INTO member FROM public.organization_members
   WHERE organization_id = inv.organization_id AND user_id = uid FOR UPDATE;
  IF FOUND AND member.status = 'active' AND (member.role = 'owner' OR member.role = inv.role) THEN
    RAISE EXCEPTION 'already a member' USING ERRCODE = 'check_violation', HINT = 'ALREADY_MEMBER';
  ELSIF FOUND THEN
    UPDATE public.organization_members SET role = inv.role, status = 'active', updated_at = now() WHERE id = member.id;
  ELSE
    INSERT INTO public.organization_members (organization_id, user_id, role, status)
    VALUES (inv.organization_id, uid, inv.role, 'active');
  END IF;

  SELECT id INTO own_barber FROM public.barbers WHERE organization_id = inv.organization_id AND user_id = uid;
  IF inv.barber_id IS NOT NULL THEN
    IF own_barber IS NOT NULL AND own_barber <> inv.barber_id THEN
      RAISE EXCEPTION 'user already has another barber profile' USING ERRCODE = 'check_violation', HINT = 'BARBER_TAKEN';
    END IF;
    UPDATE public.barbers SET user_id = uid, updated_at = now()
     WHERE id = inv.barber_id AND organization_id = inv.organization_id AND (user_id IS NULL OR user_id = uid);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'barber profile linked to another account' USING ERRCODE = 'check_violation', HINT = 'BARBER_TAKEN';
    END IF;
  ELSIF inv.role = 'barber' AND own_barber IS NULL THEN
    INSERT INTO public.barbers (organization_id, user_id, display_name)
    VALUES (inv.organization_id, uid, inv.name);
  END IF;

  UPDATE public.organization_invitations SET accepted_at = now(), accepted_by = uid WHERE id = inv.id;

  INSERT INTO public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (inv.organization_id, uid, 'invitation.accept', 'invitation', inv.id::text, jsonb_build_object('role', inv.role));

  RETURN inv.organization_id;
END $$;
--> statement-breakpoint
GRANT SELECT, UPDATE ON public.organization_invitations TO barber_definer;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.organization_members, public.barbers TO barber_definer;
--> statement-breakpoint
GRANT SELECT ON public.users TO barber_definer;
--> statement-breakpoint
ALTER FUNCTION app.invitation_preview(text) OWNER TO barber_definer;
--> statement-breakpoint
ALTER FUNCTION app.accept_invitation(text) OWNER TO barber_definer;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.invitation_preview(text), app.accept_invitation(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.invitation_preview(text), app.accept_invitation(text) TO barber_app;
