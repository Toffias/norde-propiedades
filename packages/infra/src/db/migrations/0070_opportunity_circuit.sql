ALTER TABLE "core"."opportunities" ADD COLUMN "assigned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "core"."opportunities" ADD COLUMN "overdue_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "core"."opportunity_settings" ADD COLUMN "tokko_states" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "core"."opportunity_stages" ADD COLUMN "response_hours" integer;--> statement-breakpoint
ALTER TABLE "core"."opportunity_stages" ADD COLUMN "replaced_by_id" uuid;--> statement-breakpoint
CREATE INDEX "opportunities_deadline_idx" ON "core"."opportunities" USING btree ("stage_id","status_changed_at") WHERE "core"."opportunities"."agent_id" is not null and "core"."opportunities"."overdue_at" is null;--> statement-breakpoint
-- Circuito de oportunidades (#272): Pendiente contactar → Contactado → Interesado → Visita agendada,
-- o No interesado (cierra). Se renombran los estados de fábrica que Norde no cambió.
UPDATE "core"."opportunity_stages" SET "name" = 'Pendiente contactar', "updated_at" = now(), "updated_by" = 'system:import'
WHERE "id" = '01920000-0000-7000-8000-000000000101' AND "name" = 'Nuevo';--> statement-breakpoint
UPDATE "core"."opportunity_stages" SET "name" = 'Visita agendada', "updated_at" = now(), "updated_by" = 'system:import'
WHERE "id" = '01920000-0000-7000-8000-000000000103' AND "name" = 'Visitando';--> statement-breakpoint
UPDATE "core"."opportunity_stages" SET "name" = 'No interesado', "updated_at" = now(), "updated_by" = 'system:import'
WHERE "id" = '01920000-0000-7000-8000-000000000106' AND "name" = 'Perdida';--> statement-breakpoint
INSERT INTO "core"."opportunity_stages" ("id", "name", "color", "position", "category", "is_active", "created_at", "updated_at", "created_by", "updated_by")
VALUES ('01920000-0000-7000-8000-000000000108', 'Interesado', '#10b981', 0, 'interested', true, now(), now(), 'system:import', 'system:import')
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
-- Los tabs siguen el circuito; los demás estados quedan después, en el orden que tenían.
WITH ordered AS (
  SELECT "id", row_number() OVER (
    ORDER BY CASE "id"
      WHEN '01920000-0000-7000-8000-000000000101' THEN 0
      WHEN '01920000-0000-7000-8000-000000000102' THEN 1
      WHEN '01920000-0000-7000-8000-000000000108' THEN 2
      WHEN '01920000-0000-7000-8000-000000000103' THEN 3
      WHEN '01920000-0000-7000-8000-000000000106' THEN 4
      ELSE 5
    END, "position", "id"
  ) - 1 AS "next_position"
  FROM "core"."opportunity_stages"
)
UPDATE "core"."opportunity_stages" s SET "position" = ordered."next_position"
FROM ordered WHERE s."id" = ordered."id" AND s."position" <> ordered."next_position";--> statement-breakpoint
-- Plazos de fábrica: 24 h para contactar, 48 h para definir el interés, 24 h para coordinar la visita.
UPDATE "core"."opportunity_stages" SET "response_hours" = 24 WHERE "id" IN ('01920000-0000-7000-8000-000000000101', '01920000-0000-7000-8000-000000000108');--> statement-breakpoint
UPDATE "core"."opportunity_stages" SET "response_hours" = 48 WHERE "id" = '01920000-0000-7000-8000-000000000102';--> statement-breakpoint
-- El plazo corre desde que la recibió su agente: para las de hoy, desde su último cambio de estado.
UPDATE "core"."opportunities" SET "assigned_at" = coalesce("status_changed_at", "updated_at")
WHERE "agent_id" IS NOT NULL AND "assigned_at" IS NULL;--> statement-breakpoint
-- Las que ya vencieron quedan marcadas sin avisar: no se manda una ola de avisos por lo viejo.
UPDATE "core"."opportunities" o SET "overdue_at" = now()
FROM "core"."opportunity_stages" s
WHERE o."stage_id" = s."id" AND s."response_hours" IS NOT NULL AND o."agent_id" IS NOT NULL
  AND o."overdue_at" IS NULL AND o."status" NOT IN ('won', 'lost')
  AND greatest(coalesce(o."status_changed_at", o."updated_at"), o."assigned_at") + s."response_hours" * interval '1 hour' <= now();--> statement-breakpoint
-- Mapeador de estados de Tokko de fábrica (lo que se decidió el 2026-10-20).
UPDATE "core"."opportunity_settings" SET "tokko_states" = '[{"name":"Pendiente contactar","stageId":"01920000-0000-7000-8000-000000000101"},{"name":"Tomar acción","stageId":"01920000-0000-7000-8000-000000000102"},{"name":"Cerrado","stageId":null}]'::jsonb
WHERE "tokko_states" = '[]'::jsonb AND EXISTS (SELECT 1 FROM "core"."opportunity_stages" WHERE "id" = '01920000-0000-7000-8000-000000000101') AND EXISTS (SELECT 1 FROM "core"."opportunity_stages" WHERE "id" = '01920000-0000-7000-8000-000000000102');
