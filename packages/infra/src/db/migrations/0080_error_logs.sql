CREATE TABLE "core"."error_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"app" text NOT NULL,
	"level" text NOT NULL,
	"message" text NOT NULL,
	"error_type" text,
	"error_message" text,
	"stack" text,
	"context" jsonb
);
--> statement-breakpoint
CREATE INDEX "error_logs_occurred_idx" ON "core"."error_logs" USING btree ("occurred_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "error_logs_app_occurred_idx" ON "core"."error_logs" USING btree ("app","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "error_logs_level_occurred_idx" ON "core"."error_logs" USING btree ("level","occurred_at" DESC NULLS LAST);