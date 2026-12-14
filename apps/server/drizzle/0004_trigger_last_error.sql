ALTER TABLE "trigger_states" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "trigger_states" ADD COLUMN "last_error_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trigger_states" ADD CONSTRAINT "trigger_states_error_at" CHECK (("trigger_states"."last_error" IS NULL) = ("trigger_states"."last_error_at" IS NULL));