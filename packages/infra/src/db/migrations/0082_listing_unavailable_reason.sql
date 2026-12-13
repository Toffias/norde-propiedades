-- #308: el motivo "el portal no respondió" deja de prometer un reintento "en unos minutos". El
-- panel calcula si la cola todavía reintenta. Solo cambia el texto guardado; el historial queda igual.
UPDATE "core"."portal_listings"
SET "last_error" = 'El portal no respondió.'
WHERE "last_error" = 'El portal no respondió. Se vuelve a intentar en unos minutos.';
