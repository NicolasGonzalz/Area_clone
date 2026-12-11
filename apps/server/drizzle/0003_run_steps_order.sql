ALTER TABLE "run_steps" ADD COLUMN "position" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "run_steps" ADD COLUMN "started_at" timestamp with time zone NOT NULL;--> statement-breakpoint
ALTER TABLE "run_steps" ADD COLUMN "finished_at" timestamp with time zone NOT NULL;--> statement-breakpoint
ALTER TABLE "run_steps" ADD CONSTRAINT "run_steps_position" UNIQUE("run_id","position");