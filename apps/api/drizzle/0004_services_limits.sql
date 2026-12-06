CREATE UNIQUE INDEX "services_org_active_name_key" ON "services" USING btree ("organization_id",lower("name")) WHERE "services"."is_active";--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_duration_max" CHECK ("services"."duration_minutes" <= 480);--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_buffer_max" CHECK ("services"."buffer_after_minutes" <= 120 and "services"."buffer_after_minutes" % 5 = 0);--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_price_max" CHECK ("services"."price_cents" <= 1000000);