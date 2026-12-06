CREATE TABLE "booking_idempotency" (
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"appointment_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_idempotency_pkey" PRIMARY KEY("organization_id","user_id","key"),
	CONSTRAINT "booking_idempotency_key" CHECK (char_length("booking_idempotency"."key") between 8 and 128)
);
--> statement-breakpoint
ALTER TABLE "booking_idempotency" ADD CONSTRAINT "booking_idempotency_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_idempotency" ADD CONSTRAINT "booking_idempotency_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_idempotency" ADD CONSTRAINT "booking_idempotency_appointment_fk" FOREIGN KEY ("appointment_id","organization_id") REFERENCES "public"."appointments"("id","organization_id") ON DELETE no action ON UPDATE no action;