import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "payload"."neighborhood_covers" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar NOT NULL,
  	"cover_id" integer NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload"."payload_locked_documents_rels" ADD COLUMN "neighborhood_covers_id" integer;
  ALTER TABLE "payload"."neighborhood_covers" ADD CONSTRAINT "neighborhood_covers_cover_id_media_id_fk" FOREIGN KEY ("cover_id") REFERENCES "payload"."media"("id") ON DELETE set null ON UPDATE no action;
  CREATE UNIQUE INDEX "neighborhood_covers_name_idx" ON "payload"."neighborhood_covers" USING btree ("name");
  CREATE INDEX "neighborhood_covers_cover_idx" ON "payload"."neighborhood_covers" USING btree ("cover_id");
  CREATE INDEX "neighborhood_covers_updated_at_idx" ON "payload"."neighborhood_covers" USING btree ("updated_at");
  CREATE INDEX "neighborhood_covers_created_at_idx" ON "payload"."neighborhood_covers" USING btree ("created_at");
  ALTER TABLE "payload"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_neighborhood_covers_fk" FOREIGN KEY ("neighborhood_covers_id") REFERENCES "payload"."neighborhood_covers"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_neighborhood_covers_id_idx" ON "payload"."payload_locked_documents_rels" USING btree ("neighborhood_covers_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload"."neighborhood_covers" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "payload"."neighborhood_covers" CASCADE;
  ALTER TABLE "payload"."payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_neighborhood_covers_fk";
  
  DROP INDEX "payload"."payload_locked_documents_rels_neighborhood_covers_id_idx";
  ALTER TABLE "payload"."payload_locked_documents_rels" DROP COLUMN "neighborhood_covers_id";`)
}
