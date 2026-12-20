import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_finance_entries_category" AS ENUM('income', 'refund', 'mentor', 'ads', 'software', 'fees', 'tax', 'other');
  CREATE TABLE "finance_entries" (
    "id" serial PRIMARY KEY NOT NULL,
    "title" varchar NOT NULL,
    "category" "enum_finance_entries_category" NOT NULL,
    "amount_rubles" numeric NOT NULL,
    "day" varchar NOT NULL,
    "voided" boolean DEFAULT false,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  CREATE INDEX "finance_entries_day_idx" ON "finance_entries" USING btree ("day");
  CREATE INDEX "finance_entries_updated_at_idx" ON "finance_entries" USING btree ("updated_at");
  CREATE INDEX "finance_entries_created_at_idx" ON "finance_entries" USING btree ("created_at");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "finance_entries" CASCADE;
  DROP TYPE "public"."enum_finance_entries_category";`)
}
