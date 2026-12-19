import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_lesson_feedback_helpful" AS ENUM('yes', 'no');
  CREATE TABLE "lesson_feedback" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" integer NOT NULL,
    "lesson_id" integer NOT NULL,
    "helpful" "enum_lesson_feedback_helpful" NOT NULL,
    "comment" varchar,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  ALTER TABLE "lesson_feedback" ADD CONSTRAINT "lesson_feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "lesson_feedback" ADD CONSTRAINT "lesson_feedback_lesson_id_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."lessons"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "lesson_feedback_user_idx" ON "lesson_feedback" USING btree ("user_id");
  CREATE INDEX "lesson_feedback_lesson_idx" ON "lesson_feedback" USING btree ("lesson_id");
  CREATE INDEX "lesson_feedback_updated_at_idx" ON "lesson_feedback" USING btree ("updated_at");
  CREATE INDEX "lesson_feedback_created_at_idx" ON "lesson_feedback" USING btree ("created_at");
  CREATE UNIQUE INDEX "user_lesson_1_idx" ON "lesson_feedback" USING btree ("user_id","lesson_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "lesson_feedback" CASCADE;
  DROP TYPE "public"."enum_lesson_feedback_helpful";`)
}
