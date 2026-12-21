import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "video_checks" (
    "id" serial PRIMARY KEY NOT NULL,
    "source" varchar NOT NULL,
    "due_at" timestamp(3) with time zone NOT NULL,
    "checked_at" timestamp(3) with time zone,
    "result" varchar,
    "failures" numeric DEFAULT 0 NOT NULL,
    "claim" varchar,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  CREATE UNIQUE INDEX "video_checks_source_idx" ON "video_checks" USING btree ("source");
  CREATE INDEX "video_checks_due_at_idx" ON "video_checks" USING btree ("due_at");
  CREATE INDEX "video_checks_updated_at_idx" ON "video_checks" USING btree ("updated_at");
  CREATE INDEX "video_checks_created_at_idx" ON "video_checks" USING btree ("created_at");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "video_checks" CASCADE;`)
}
