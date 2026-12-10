import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "learning_history_entries" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" integer NOT NULL,
    "key" varchar NOT NULL,
    "kind" varchar NOT NULL,
    "at" timestamp(3) with time zone NOT NULL,
    "course_id" numeric,
    "lesson_id" numeric,
    "target_id" numeric,
    "path" varchar,
    "details" jsonb,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  ALTER TABLE "learning_history_entries" ADD CONSTRAINT "learning_history_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "learning_history_entries_user_idx" ON "learning_history_entries" USING btree ("user_id");
  CREATE UNIQUE INDEX "learning_history_entries_key_idx" ON "learning_history_entries" USING btree ("key");
  CREATE INDEX "learning_history_entries_updated_at_idx" ON "learning_history_entries" USING btree ("updated_at");
  CREATE INDEX "learning_history_entries_created_at_idx" ON "learning_history_entries" USING btree ("created_at");
  CREATE INDEX "user_at_1_idx" ON "learning_history_entries" USING btree ("user_id","at");
  CREATE INDEX "kind_at_idx" ON "learning_history_entries" USING btree ("kind","at");

  INSERT INTO learning_history_entries (user_id, key, kind, at, course_id, lesson_id, target_id, path)
  SELECT user_id, event_key, type::text, at, course_id, lesson_id,
    coalesce(task_id, achievement_id, certificate_id), path
  FROM student_learning_events
  WHERE type::text NOT IN ('logout') AND path IS DISTINCT FROM '/admin'
  ON CONFLICT (key) DO NOTHING;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "learning_history_entries" CASCADE;`)
}
