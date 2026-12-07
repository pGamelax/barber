-- ADR-055: remarcar. Lembretes passam a se referir ao horário (novo horário, novos lembretes).
ALTER TABLE "appointment_reminders" ADD COLUMN "starts_at" timestamp with time zone;--> statement-breakpoint
UPDATE "appointment_reminders" r SET "starts_at" = a."starts_at" FROM "appointments" a WHERE a."id" = r."appointment_id";--> statement-breakpoint
ALTER TABLE "appointment_reminders" ALTER COLUMN "starts_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "rescheduled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "appointment_reminders" DROP CONSTRAINT "appointment_reminders_pkey";
--> statement-breakpoint
ALTER TABLE "appointment_reminders" ADD CONSTRAINT "appointment_reminders_pkey" PRIMARY KEY("appointment_id","kind","starts_at");
