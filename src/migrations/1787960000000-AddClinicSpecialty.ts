import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Specialty of the clinic / doctor (e.g. "Πλαστικός Χειρουργός"), shown under the clinic's
 * name on its public page. Optional.
 */
export class AddClinicSpecialty1787960000000 implements MigrationInterface {
  name = 'AddClinicSpecialty1787960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "clinics" ADD COLUMN IF NOT EXISTS "specialty" varchar(120)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "clinics" DROP COLUMN IF EXISTS "specialty"`);
  }
}
