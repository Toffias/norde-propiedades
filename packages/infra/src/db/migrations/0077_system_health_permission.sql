-- El diagnóstico del sistema (ADR 0060): lo ve el administrador. Solo datos, idempotente.
INSERT INTO "core"."role_permissions" ("role_id", "permission", "created_at", "created_by")
SELECT r."id", 'system-health:*', now(), 'system:import'
FROM "core"."roles" r
WHERE r."key" = 'admin'
ON CONFLICT ("role_id", "permission") DO NOTHING;
