CREATE TABLE "push_tokens" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"app" text NOT NULL,
	"platform" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_tokens_app" CHECK ("push_tokens"."app" in ('gestao', 'cliente')),
	CONSTRAINT "push_tokens_platform" CHECK ("push_tokens"."platform" in ('ios', 'android')),
	CONSTRAINT "push_tokens_format" CHECK ("push_tokens"."token" ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$')
);
--> statement-breakpoint
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_tokens_user_idx" ON "push_tokens" USING btree ("user_id","app");