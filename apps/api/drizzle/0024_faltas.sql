ALTER TABLE "customers" ADD COLUMN "no_show_forgiven_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "no_show_block_threshold" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_no_show_threshold" CHECK ("organizations"."no_show_block_threshold" between 0 and 20);