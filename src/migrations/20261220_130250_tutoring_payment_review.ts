import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_tutoring_participants_legacy_payment_state" AS ENUM('pending', 'paid', 'excluded');
  ALTER TABLE "tutoring_participants" ADD COLUMN "legacy_payment_state" "enum_tutoring_participants_legacy_payment_state";
  ALTER TABLE "tutoring_participants" ADD COLUMN "legacy_payment_day" varchar;
  ALTER TABLE "tutoring_participants" ADD COLUMN "legacy_payment_rubles" numeric;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "tutoring_participants" DROP COLUMN "legacy_payment_state";
  ALTER TABLE "tutoring_participants" DROP COLUMN "legacy_payment_day";
  ALTER TABLE "tutoring_participants" DROP COLUMN "legacy_payment_rubles";
  DROP TYPE "public"."enum_tutoring_participants_legacy_payment_state";`)
}
