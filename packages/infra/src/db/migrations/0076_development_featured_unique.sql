-- La columna `featured` no se usaba: se limpia antes del índice único por si alguna fila vieja quedó en true.
UPDATE "core"."developments" SET "featured" = false WHERE "featured";--> statement-breakpoint
CREATE UNIQUE INDEX "developments_featured_uq" ON "core"."developments" USING btree ("featured") WHERE featured;
