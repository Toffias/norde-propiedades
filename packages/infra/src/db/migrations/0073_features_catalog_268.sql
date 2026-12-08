-- Catálogo de servicios, ambientes y adicionales según el feedback de Norde (#268). Solo datos:
--   · Servicios: quedan agua corriente, agua potable, electricidad, gas natural, energía trifásica,
--     cable, losa radiante y WiFi (el "Internet" de antes). El resto se desactiva: no se borra,
--     porque una propiedad puede tenerlo marcado (ADR 0014).
--   · Adicionales: se suman los que faltan. Los repetidos se unifican: "Seguridad 24 h" pasa a
--     "Seguridad"; lavadero y quincho ya están en ambientes y amoblado es un sí o no de la ficha.
-- Lo que Norde ya haya creado a mano con el mismo nombre se respeta (y se reactiva). Cada cambio
-- queda en `audit_log` como `system:import`. Idempotente.
--
-- `uuidv7()` es nativa recién en PostgreSQL 18 y el proyecto usa 17 (ADR 0041): se arma con una
-- función temporal de la sesión, como en 0036.

CREATE OR REPLACE FUNCTION pg_temp.uuidv7() RETURNS uuid LANGUAGE sql VOLATILE AS $$
  SELECT encode(
    set_bit(set_bit(
      overlay(uuid_send(gen_random_uuid())
        PLACING substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3)
        FROM 1 FOR 6),
    52, 1), 53, 1),
  'hex')::uuid
$$;--> statement-breakpoint

CREATE TEMP TABLE "catalog_268" ("kind" text, "key" text, "name" text, "position" integer);--> statement-breakpoint

INSERT INTO "catalog_268" ("kind", "key", "name", "position") VALUES
  ('service', 'service-agua-potable', 'Agua potable', 20),
  ('service', 'service-energia-trifasica', 'Energía trifásica', 21),
  ('service', 'service-losa-radiante', 'Losa radiante', 22),
  ('amenity', 'amenity-accesibilidad-para-movilidad-reducida', 'Accesibilidad para movilidad reducida', 20),
  ('amenity', 'amenity-al-rio', 'Al río', 21),
  ('amenity', 'amenity-alarma', 'Alarma', 22),
  ('amenity', 'amenity-amenities', 'Amenities', 23),
  ('amenity', 'amenity-armarios-empotrados', 'Armarios empotrados', 24),
  ('amenity', 'amenity-barrio-privado', 'Barrio privado', 25),
  ('amenity', 'amenity-caldera', 'Caldera', 26),
  ('amenity', 'amenity-caldera-central', 'Caldera central', 27),
  ('amenity', 'amenity-calefaccion-frio-calor', 'Calefacción frío/calor', 28),
  ('amenity', 'amenity-calefaccion-por-aire', 'Calefacción por aire', 29),
  ('amenity', 'amenity-calefaccion-por-gas', 'Calefacción por gas', 30),
  ('amenity', 'amenity-chimenea', 'Chimenea', 31),
  ('amenity', 'amenity-cochera-fija', 'Cochera fija', 32),
  ('amenity', 'amenity-estilo-moderno', 'Estilo moderno', 33),
  ('amenity', 'amenity-heladera', 'Heladera', 34),
  ('amenity', 'amenity-lavarropas', 'Lavarropas', 35),
  ('amenity', 'amenity-lavavajillas', 'Lavavajillas', 36),
  ('amenity', 'amenity-luminoso', 'Luminoso', 37),
  ('amenity', 'amenity-parrilla-techada', 'Parrilla techada', 38),
  ('amenity', 'amenity-pileta-cubierta', 'Pileta cubierta', 39),
  ('amenity', 'amenity-pileta-descubierta', 'Pileta descubierta', 40),
  ('amenity', 'amenity-porton-corredizo', 'Portón corredizo', 41),
  ('amenity', 'amenity-porton-levadizo', 'Portón levadizo', 42),
  ('amenity', 'amenity-portones-electricos', 'Portones eléctricos', 43),
  ('amenity', 'amenity-preinstalacion-de-aire-acondicionado', 'Preinstalación de aire acondicionado', 44),
  ('amenity', 'amenity-puerta-de-garaje-automatica', 'Puerta de garaje automática', 45),
  ('amenity', 'amenity-riego-automatico', 'Riego automático', 46),
  ('amenity', 'amenity-secarropas', 'Secarropas', 47),
  ('amenity', 'amenity-techo-de-losa', 'Techo de losa', 48),
  ('amenity', 'amenity-techo-de-teja', 'Techo de teja', 49),
  ('amenity', 'amenity-termo-a-gas', 'Termo a gas', 50),
  ('amenity', 'amenity-termotanque-individual', 'Termotanque individual', 51),
  ('amenity', 'amenity-ubicacion-tranquila', 'Ubicación tranquila', 52),
  ('amenity', 'amenity-una-planta', 'Una planta', 53),
  ('amenity', 'amenity-ventanas-de-doble-acristalamiento', 'Ventanas de doble acristalamiento', 54),
  ('amenity', 'amenity-zona-de-parrillas', 'Zona de parrillas', 55);--> statement-breakpoint

-- Altas: las que no existen ni por clave ni por nombre.
CREATE TEMP TABLE "catalog_268_created" AS
WITH "inserted" AS (
  INSERT INTO "core"."features" ("id", "kind", "key", "name", "position", "is_active", "created_at", "updated_at", "created_by", "updated_by")
  SELECT pg_temp.uuidv7(), c."kind", c."key", c."name", c."position", true, now(), now(), 'system:import', 'system:import'
  FROM "catalog_268" c
  WHERE NOT EXISTS (
    SELECT 1 FROM "core"."features" f
    WHERE f."key" = c."key"
       OR (f."kind" = c."kind" AND core.search_normalize(f."name") = core.search_normalize(c."name"))
  )
  RETURNING "id", "kind", "name", "position"
)
SELECT * FROM "inserted";--> statement-breakpoint

INSERT INTO "core"."audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "changes", "source", "occurred_at")
SELECT pg_temp.uuidv7(), 'system:import', 'feature.created', 'feature', c."id"::text,
  jsonb_build_object(
    'name', jsonb_build_object('before', NULL, 'after', c."name"),
    'kind', jsonb_build_object('before', NULL, 'after', c."kind"),
    'position', jsonb_build_object('before', NULL, 'after', c."position"),
    'isActive', jsonb_build_object('before', NULL, 'after', true)
  ),
  'import', now()
FROM "catalog_268_created" c;--> statement-breakpoint

-- Renombres: "Internet" → "WiFi" y "Seguridad 24 h" → "Seguridad", si el nombre no está tomado.
CREATE TEMP TABLE "catalog_268_renamed" AS
SELECT f."id", f."name" AS "before", r."name" AS "after"
FROM "core"."features" f
JOIN (VALUES ('service-internet', 'WiFi'), ('amenity-seguridad-24-h', 'Seguridad')) AS r("key", "name")
  ON r."key" = f."key"
WHERE f."name" <> r."name"
  AND NOT EXISTS (
    SELECT 1 FROM "core"."features" o
    WHERE o."kind" = f."kind" AND o."id" <> f."id"
      AND core.search_normalize(o."name") = core.search_normalize(r."name")
  );--> statement-breakpoint

INSERT INTO "core"."audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "changes", "source", "occurred_at")
SELECT pg_temp.uuidv7(), 'system:import', 'feature.updated', 'feature', r."id"::text,
  jsonb_build_object('name', jsonb_build_object('before', r."before", 'after', r."after")),
  'import', now()
FROM "catalog_268_renamed" r;--> statement-breakpoint

UPDATE "core"."features" f
SET "name" = r."after", "updated_at" = now(), "updated_by" = 'system:import'
FROM "catalog_268_renamed" r
WHERE f."id" = r."id";--> statement-breakpoint

-- Activación: los ocho servicios que quedan y los adicionales de la lista; desactivación: el
-- resto de los servicios.
CREATE TEMP TABLE "catalog_268_toggled" AS
SELECT f."id", f."is_active" AS "before", NOT f."is_active" AS "after"
FROM "core"."features" f
WHERE (
    f."kind" = 'service' AND f."is_active" <> (
      f."key" IN ('service-agua-corriente', 'service-electricidad', 'service-gas-natural', 'service-cable', 'service-internet')
      OR EXISTS (
        SELECT 1 FROM "catalog_268" c
        WHERE c."kind" = 'service'
          AND (c."key" = f."key" OR core.search_normalize(c."name") = core.search_normalize(f."name"))
      )
    )
  )
  OR (
    f."kind" = 'amenity' AND NOT f."is_active" AND EXISTS (
      SELECT 1 FROM "catalog_268" c
      WHERE c."kind" = 'amenity'
        AND (c."key" = f."key" OR core.search_normalize(c."name") = core.search_normalize(f."name"))
    )
  );--> statement-breakpoint

INSERT INTO "core"."audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "changes", "source", "occurred_at")
SELECT pg_temp.uuidv7(), 'system:import', 'feature.updated', 'feature', t."id"::text,
  jsonb_build_object('isActive', jsonb_build_object('before', t."before", 'after', t."after")),
  'import', now()
FROM "catalog_268_toggled" t;--> statement-breakpoint

UPDATE "core"."features" f
SET "is_active" = t."after", "updated_at" = now(), "updated_by" = 'system:import'
FROM "catalog_268_toggled" t
WHERE f."id" = t."id";--> statement-breakpoint

DROP TABLE "catalog_268_toggled";--> statement-breakpoint
DROP TABLE "catalog_268_renamed";--> statement-breakpoint
DROP TABLE "catalog_268_created";--> statement-breakpoint
DROP TABLE "catalog_268";
