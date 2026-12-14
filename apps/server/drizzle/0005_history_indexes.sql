CREATE INDEX "jobs_workflow" ON "jobs" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "runs_workflow_started" ON "runs" USING btree ("workflow_id","started_at");--> statement-breakpoint
CREATE INDEX "runs_job" ON "runs" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "workflows_user_created" ON "workflows" USING btree ("user_id","created_at");