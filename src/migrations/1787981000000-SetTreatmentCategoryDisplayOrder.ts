import { MigrationInterface, QueryRunner } from "typeorm";
import { foldSql } from "../common/utils/name-search.util";

/**
 * Gives the main treatment categories the display order asked for by the business
 * (Face, Body, Plastic Surgery, Laser Hair Removal, Skin Care, Dermatology, Aesthetic
 * Gynaecology, Dentistry, Longevity, Medical Consultation). Categories are matched by a
 * word of their name, ignoring accents and case; any other main category goes after these.
 * Only rows that still have the default order (0) are touched, so an order already set in
 * the admin panel is kept. Subcategories are left as they are (alphabetical under their parent).
 */
export class SetTreatmentCategoryDisplayOrder1787981000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        const name = foldSql('"name"');
        await queryRunner.query(`
            UPDATE "treatment_categories"
            SET "sortOrder" = CASE
                WHEN ${name} LIKE '%πλαστικ%' OR ${name} LIKE '%plastic%' THEN 30
                WHEN ${name} LIKE '%αποτριχωσ%' OR ${name} LIKE '%hair removal%' THEN 40
                WHEN ${name} LIKE '%γυναικολογ%' OR ${name} LIKE '%gynec%' OR ${name} LIKE '%gynaec%' THEN 70
                WHEN ${name} LIKE '%δερματολογ%' OR ${name} LIKE '%dermatolog%' THEN 60
                WHEN ${name} LIKE '%οδοντ%' OR ${name} LIKE '%dent%' THEN 80
                WHEN ${name} LIKE '%longevity%' OR ${name} LIKE '%μακροζω%' OR ${name} LIKE '%ευεξια%' THEN 90
                WHEN ${name} LIKE '%συμβουλ%' OR ${name} LIKE '%consult%' THEN 100
                WHEN ${name} LIKE '%skin care%' OR ${name} LIKE '%skincare%' OR ${name} LIKE '%περιποιησ%' THEN 50
                WHEN ${name} LIKE '%προσωπ%' OR ${name} LIKE '%face%' OR ${name} LIKE '%facial%' THEN 10
                WHEN ${name} LIKE '%σωμα%' OR ${name} LIKE '%body%' THEN 20
                ELSE 500
            END
            WHERE "parentId" IS NULL AND "sortOrder" = 0
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            UPDATE "treatment_categories" SET "sortOrder" = 0
            WHERE "parentId" IS NULL AND "sortOrder" IN (10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 500)
        `);
    }
}
