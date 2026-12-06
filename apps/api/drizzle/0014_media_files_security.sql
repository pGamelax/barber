-- =============================================================================
-- 0014 — Fotos de profissionais (ADR-046): RLS, FK composta e leitura pública só da imagem
-- =============================================================================

ALTER TABLE public.media_files ADD CONSTRAINT media_files_id_org_key UNIQUE (id, organization_id);
--> statement-breakpoint
ALTER TABLE public.barbers ADD CONSTRAINT barbers_photo_fk FOREIGN KEY (photo_media_id, organization_id)
  REFERENCES public.media_files (id, organization_id);
--> statement-breakpoint
ALTER TABLE public.media_files ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.media_files FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.media_files FOR ALL TO barber_app
  USING      (app.current_scope() = 'tenant' AND organization_id = app.current_org_id())
  WITH CHECK (app.current_scope() = 'tenant' AND organization_id = app.current_org_id());
--> statement-breakpoint
CREATE POLICY admin_read ON public.media_files FOR SELECT TO barber_app
  USING (app.current_scope() = 'admin');
--> statement-breakpoint
CREATE TRIGGER media_files_org_immutable BEFORE UPDATE OF organization_id ON public.media_files
  FOR EACH ROW EXECUTE FUNCTION app.prevent_org_change();
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.media_files TO barber_app;
--> statement-breakpoint
GRANT SELECT ON public.media_files TO barber_worker;
--> statement-breakpoint

-- A foto aparece no app, na agenda e na página pública: qualquer um com o id (UUID aleatório,
-- trocado a cada foto nova) recebe só o tipo e os bytes — nada de barbearia ou autor.
CREATE FUNCTION app.media_get(p_id uuid)
RETURNS TABLE (content_type text, bytes bytea, sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT m.content_type, m.bytes, m.sha256 FROM public.media_files m WHERE m.id = p_id
$$;
--> statement-breakpoint
GRANT SELECT ON public.media_files TO barber_definer;
--> statement-breakpoint
ALTER FUNCTION app.media_get(uuid) OWNER TO barber_definer;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.media_get(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.media_get(uuid) TO barber_app;
