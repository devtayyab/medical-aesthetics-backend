import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-therapy settings for surgical procedures, where the price is only the consultation fee:
 *  - "priceLabel" / "priceLabelEn": optional text shown next to the price instead of the default
 *    "Starts from" (e.g. "Ιατρική Επίσκεψη" / "Medical Consultation"). NULL keeps the default label.
 *  - "bookAsTreatmentId": optional id of another therapy (the consultation) that the public "Book"
 *    button books instead of this one, so appointments are recorded as the consultation.
 *    NULL books the therapy itself.
 */
export class AddTreatmentPriceLabel1787950000000 implements MigrationInterface {
  name = 'AddTreatmentPriceLabel1787950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "treatments" ADD COLUMN IF NOT EXISTS "priceLabel" varchar(60)`);
    await queryRunner.query(`ALTER TABLE "treatments" ADD COLUMN IF NOT EXISTS "priceLabelEn" varchar(60)`);
    await queryRunner.query(`ALTER TABLE "treatments" ADD COLUMN IF NOT EXISTS "bookAsTreatmentId" uuid`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "treatments" DROP COLUMN IF EXISTS "bookAsTreatmentId"`);
    await queryRunner.query(`ALTER TABLE "treatments" DROP COLUMN IF EXISTS "priceLabelEn"`);
    await queryRunner.query(`ALTER TABLE "treatments" DROP COLUMN IF EXISTS "priceLabel"`);
  }
}
