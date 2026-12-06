CREATE TYPE "public"."exception_kind" AS ENUM('unavailable', 'available');--> statement-breakpoint
CREATE TABLE "availability_exceptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"barber_id" uuid,
	"kind" "exception_kind" DEFAULT 'unavailable' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"all_day" boolean DEFAULT false NOT NULL,
	"reason" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "availability_exceptions_order" CHECK ("availability_exceptions"."starts_at" < "availability_exceptions"."ends_at"),
	CONSTRAINT "availability_exceptions_span" CHECK ("availability_exceptions"."ends_at" - "availability_exceptions"."starts_at" <= interval '366 days'),
	CONSTRAINT "availability_exceptions_reason" CHECK ("availability_exceptions"."reason" is null or char_length("availability_exceptions"."reason") <= 120)
);
--> statement-breakpoint
CREATE TABLE "barber_availability" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"barber_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"starts_at" time NOT NULL,
	"ends_at" time NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "barber_availability_weekday" CHECK ("barber_availability"."weekday" between 0 and 6),
	CONSTRAINT "barber_availability_order" CHECK ("barber_availability"."starts_at" < "barber_availability"."ends_at"),
	CONSTRAINT "barber_availability_step" CHECK (extract(second from "barber_availability"."starts_at") = 0 and extract(minute from "barber_availability"."starts_at")::int % 5 = 0 and extract(second from "barber_availability"."ends_at") = 0 and extract(minute from "barber_availability"."ends_at")::int % 5 = 0)
);
--> statement-breakpoint
CREATE TABLE "business_hours" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"opens_at" time NOT NULL,
	"closes_at" time NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_hours_weekday" CHECK ("business_hours"."weekday" between 0 and 6),
	CONSTRAINT "business_hours_order" CHECK ("business_hours"."opens_at" < "business_hours"."closes_at"),
	CONSTRAINT "business_hours_step" CHECK (extract(second from "business_hours"."opens_at") = 0 and extract(minute from "business_hours"."opens_at")::int % 5 = 0 and extract(second from "business_hours"."closes_at") = 0 and extract(minute from "business_hours"."closes_at")::int % 5 = 0)
);
--> statement-breakpoint
ALTER TABLE "availability_exceptions" ADD CONSTRAINT "availability_exceptions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability_exceptions" ADD CONSTRAINT "availability_exceptions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability_exceptions" ADD CONSTRAINT "availability_exceptions_barber_fk" FOREIGN KEY ("barber_id","organization_id") REFERENCES "public"."barbers"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barber_availability" ADD CONSTRAINT "barber_availability_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barber_availability" ADD CONSTRAINT "barber_availability_barber_fk" FOREIGN KEY ("barber_id","organization_id") REFERENCES "public"."barbers"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_hours" ADD CONSTRAINT "business_hours_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "availability_exceptions_org_idx" ON "availability_exceptions" USING btree ("organization_id","starts_at");--> statement-breakpoint
CREATE INDEX "availability_exceptions_barber_idx" ON "availability_exceptions" USING btree ("barber_id","starts_at");--> statement-breakpoint
CREATE INDEX "barber_availability_barber_idx" ON "barber_availability" USING btree ("barber_id","weekday");--> statement-breakpoint
CREATE INDEX "barber_availability_org_idx" ON "barber_availability" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "business_hours_org_idx" ON "business_hours" USING btree ("organization_id","weekday");