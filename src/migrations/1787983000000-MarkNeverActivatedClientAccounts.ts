import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Client list 22/12 #41: customers who never logged in were shown as activated.
 *
 * "accountSetupPending" was added with DEFAULT false and no backfill, so every customer
 * account that existed before (or was created by a path that did not set it) reads as
 * activated even though nobody ever set a password or logged in.
 *
 * A customer account counts as never activated when it has never logged in AND its email
 * was never verified (setting a password through the emailed link, or the 6-digit code,
 * verifies the email). Those are marked pending, so they appear under Account Invitations.
 *
 * Idempotent. down() is a no-op: the previous value was wrong and is not restored.
 */
export class MarkNeverActivatedClientAccounts1787983000000 implements MigrationInterface {
  name = 'MarkNeverActivatedClientAccounts1787983000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const result = await queryRunner.query(`
      UPDATE "users"
      SET "accountSetupPending" = true
      WHERE "role" = 'client'
        AND "accountSetupPending" = false
        AND "lastLoginAt" IS NULL
        AND COALESCE("isEmailVerified", false) = false
    `);
    const count = Array.isArray(result) && typeof result[1] === 'number' ? result[1] : 'some';
    console.log(`[MarkNeverActivatedClientAccounts] marked ${count} customer account(s) as not activated`);
  }

  public async down(): Promise<void> {
    // Not reversed (see class comment).
  }
}
