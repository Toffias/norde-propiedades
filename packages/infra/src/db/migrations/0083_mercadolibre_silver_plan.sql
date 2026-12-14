-- ADR 0062: los avisos de propiedades en MercadoLibre se publican con un plan (Plata, Oro u Oro
-- Premium), que es su tipo de aviso. Los simples de antes eran Plata: se les pone el plan. Los
-- destacados quedan sin plan: pueden ser Oro u Oro especial (vinculados de Tokko) y no se pasan a
-- Oro Premium; su tipo se sigue comparando como simple o destacado hasta que se elija un plan.
UPDATE "core"."portal_listings"
SET "plan" = 'silver'
WHERE "portal" = 'mercadolibre' AND "listing_type" = 'simple' AND "plan" IS NULL;
