CREATE TABLE "core"."ai_limit_hits" (
	"id" uuid PRIMARY KEY NOT NULL,
	"limit_key" text NOT NULL,
	"channel" text,
	"conversation_id" uuid,
	"visitor" text,
	"subject_key" text NOT NULL,
	"bucket_start" timestamp with time zone NOT NULL,
	"limit_value" bigint NOT NULL,
	"hits" integer DEFAULT 1 NOT NULL,
	"first_at" timestamp with time zone NOT NULL,
	"last_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."ai_limit_settings" (
	"source" text PRIMARY KEY NOT NULL,
	"values" jsonb NOT NULL,
	"reported_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."ai_usage" (
	"id" uuid PRIMARY KEY NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"channel" text NOT NULL,
	"kind" text NOT NULL,
	"cost_micro_usd" bigint NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"cached_input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "core"."ai_limit_hits" ADD CONSTRAINT "ai_limit_hits_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "core"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_limit_hits_bucket_uq" ON "core"."ai_limit_hits" USING btree ("limit_key","subject_key","bucket_start");--> statement-breakpoint
CREATE INDEX "ai_limit_hits_last_at_idx" ON "core"."ai_limit_hits" USING btree ("last_at");--> statement-breakpoint
CREATE INDEX "ai_limit_hits_limit_last_at_idx" ON "core"."ai_limit_hits" USING btree ("limit_key","last_at");--> statement-breakpoint
CREATE INDEX "ai_limit_hits_conversation_idx" ON "core"."ai_limit_hits" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "ai_usage_occurred_at_idx" ON "core"."ai_usage" USING btree ("occurred_at");--> statement-breakpoint
-- La pantalla "Logs de IA" (ADR 0058): la ve el administrador. Idempotente.
INSERT INTO "core"."role_permissions" ("role_id", "permission", "created_at", "created_by")
SELECT r."id", 'ai-monitoring:*', now(), 'system:import'
FROM "core"."roles" r
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
