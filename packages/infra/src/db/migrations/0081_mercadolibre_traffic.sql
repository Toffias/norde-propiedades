CREATE TABLE "core"."mercadolibre_traffic" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"direction" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"status" integer,
	"duration_ms" integer NOT NULL,
	"request_id" text,
	"refs" text NOT NULL,
	"request" text NOT NULL,
	"response" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ml_traffic_time_idx" ON "core"."mercadolibre_traffic" USING btree ("occurred_at","id");