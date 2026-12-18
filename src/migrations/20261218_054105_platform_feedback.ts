import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "platform_feedback" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" integer NOT NULL,
    "satisfaction" numeric NOT NULL,
    "ease" numeric NOT NULL,
    "recommendation" numeric NOT NULL,
    "obstacles" varchar,
    "suggestions" varchar,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  ALTER TABLE "platform_feedback" ADD CONSTRAINT "platform_feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE UNIQUE INDEX "platform_feedback_user_idx" ON "platform_feedback" USING btree ("user_id");
  CREATE INDEX "platform_feedback_updated_at_idx" ON "platform_feedback" USING btree ("updated_at");
  CREATE INDEX "platform_feedback_created_at_idx" ON "platform_feedback" USING btree ("created_at");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "platform_feedback" CASCADE;`)
}
