ALTER TABLE "organizations" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "longitude" double precision;--> statement-breakpoint
CREATE INDEX "organizations_location_idx" ON "organizations" USING btree ("latitude","longitude");--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_location" CHECK (("organizations"."latitude" is null and "organizations"."longitude" is null) or ("organizations"."latitude" between -90 and 90 and "organizations"."longitude" between -180 and 180));