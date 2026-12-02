-- Gerente: ve el historial de cambios de todo, no solo de lo suyo ("Ve y edita todo"). El rol de
-- sistema tenía solo `audit:read`. Idempotente.
INSERT INTO "core"."role_permissions" ("role_id", "permission", "created_at", "created_by")
SELECT r."id", p."permission", now(), 'system:import'
FROM (VALUES
  ('manager', 'audit:read-others')
) AS p("role_key", "permission")
JOIN "core"."roles" r ON r."key" = p."role_key"
ON CONFLICT ("role_id", "permission") DO NOTHING;
