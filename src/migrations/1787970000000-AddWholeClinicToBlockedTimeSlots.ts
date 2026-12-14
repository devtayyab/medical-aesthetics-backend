import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A blocked slot without a provider used to close the whole clinic. From now on it takes ONE
 * treatment room (like an appointment) unless it is marked "wholeClinic".
 * Existing blocks that were clearly meant for the whole clinic keep that meaning:
 * Google Calendar busy events and blocks of (almost) a full day.
 */
export class AddWholeClinicToBlockedTimeSlots1787970000000 implements MigrationInterface {
  name = 'AddWholeClinicToBlockedTimeSlots1787970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "blocked_time_slots" ADD COLUMN IF NOT EXISTS "wholeClinic" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `UPDATE "blocked_time_slots"
          SET "wholeClinic" = true
        WHERE "providerId" IS NULL
          AND ("source" = 'google_calendar' OR "endTime" - "startTime" >= interval '20 hours')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "blocked_time_slots" DROP COLUMN IF EXISTS "wholeClinic"`);
  }
}
