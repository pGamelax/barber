CREATE TABLE "billing_events" (
	"event_id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "asaas_customer_id" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "asaas_subscription_id" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "value_cents" integer;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "quantity" integer;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "paid_through" date;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "next_due_date" date;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "pending_invoice_url" text;--> statement-breakpoint
CREATE UNIQUE INDEX "subscriptions_asaas_subscription_key" ON "subscriptions" USING btree ("asaas_subscription_id");--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_value" CHECK ("subscriptions"."value_cents" is null or "subscriptions"."value_cents" > 0);