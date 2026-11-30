/**
 * Finds patients that a clinic booked for itself but that were wrongly stored as Beauty Doctors
 * customers (a bug fixed in bookings.service.ts: a clinic booking with a new mobile created a
 * CRM customer). Reports them; with --run it gives them back to the clinic.
 *
 * A patient counts as "the clinic's own" only when ALL of these hold:
 *   - every one of their appointments was booked by a clinic account (owner, doctor, secretary)
 *   - none of their appointments is a Fresha import
 *   - the account was created by the clinic's first booking (within 10 minutes of it)
 *   - they never logged in and never set a password
 *   - no lead with the same mobile (last 10 digits) or email existed before the account did
 *   - no salesperson is assigned to them in the CRM and they have no CRM history
 * Anyone who fails a single check is left exactly as they are.
 *
 *   node dist/scripts/fix-clinic-own-clients.js          report only
 *   node dist/scripts/fix-clinic-own-clients.js --run    apply
 *
 * --run changes, per patient, in one transaction:
 *   appointments  -> isBeautyDoctorsClient = false, appointmentSource = 'clinic_own', no representative
 *   user          -> isBeautyDoctorsMember = false, profile.clinicOwnClient = true, ownerClinicIds
 *   CRM           -> open automatic tasks for those appointments are cancelled; the customer record is removed
 * No email or notification is sent.
 */
import 'reflect-metadata';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DataSource } from 'typeorm';
import AppDataSource from '../config/data-source';

const CANDIDATES_SQL = `
  WITH clinic_roles AS (SELECT unnest(ARRAY['clinic_owner', 'doctor', 'secretariat']) AS role),
  per_client AS (
    SELECT a."clientId" AS id,
           COUNT(*)::int AS appointments,
           MIN(a."createdAt") AS first_booked_at,
           BOOL_AND(b.role::text IN (SELECT role FROM clinic_roles)) AS all_by_clinic,
           BOOL_OR(COALESCE(a.notes, '') ILIKE '%fresha%') AS any_fresha,
           ARRAY_AGG(DISTINCT a."clinicId"::text) AS clinic_ids
      FROM appointments a
      LEFT JOIN users b ON b.id = a."bookedById"
     WHERE a."isBeautyDoctorsClient" = true
     GROUP BY a."clientId"
  )
  SELECT u.id, u."firstName", u."lastName", u.phone, u.email, u."createdAt",
         pc.appointments, pc.clinic_ids AS "clinicIds",
         (SELECT string_agg(DISTINCT c.name, ', ') FROM clinics c WHERE c.id::text = ANY(pc.clinic_ids)) AS clinics,
         cr.id AS "recordId"
    FROM per_client pc
    JOIN users u ON u.id = pc.id
    LEFT JOIN customer_records cr ON cr."customerId"::text = u.id::text
   WHERE u.role::text = 'client'
     AND pc.all_by_clinic = true
     AND pc.any_fresha = false
     AND u."createdAt" BETWEEN pc.first_booked_at - INTERVAL '10 minutes' AND pc.first_booked_at + INTERVAL '10 minutes'
     AND u."lastLoginAt" IS NULL
     AND u."accountSetupPending" = true
     AND COALESCE(u.profile::jsonb ->> 'bulkImported', 'false') <> 'true'
     AND cr."assignedSalespersonId" IS NULL
     -- every appointment of this person is in the set above (none booked by us or by themselves)
     AND NOT EXISTS (
       SELECT 1 FROM appointments x
        LEFT JOIN users xb ON xb.id = x."bookedById"
        WHERE x."clientId" = u.id
          AND (xb.id IS NULL OR xb.role::text NOT IN (SELECT role FROM clinic_roles))
     )
     -- known to us as a lead before the clinic booked them
     AND NOT EXISTS (
       SELECT 1 FROM leads l
        WHERE l."createdAt" < u."createdAt"
          AND (
            (length(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g')) >= 10
              AND right(regexp_replace(COALESCE(l.phone, ''), '[^0-9]', '', 'g'), 10) = right(regexp_replace(u.phone, '[^0-9]', '', 'g'), 10))
            OR (u.email IS NOT NULL AND LOWER(l.email) = LOWER(u.email))
          )
     )
     -- CRM history made by our team (calls, notes, manual tasks) means they are a real contact
     AND NOT EXISTS (
       SELECT 1 FROM crm_actions t
        WHERE cr.id IS NOT NULL AND t."customerId"::text = cr.id::text
          AND COALESCE(t.metadata::jsonb ->> 'createdBy', '') <> 'system'
          AND COALESCE(t.metadata::jsonb ->> 'automationRule', '') = ''
     )
     AND NOT EXISTS (
       SELECT 1 FROM communication_logs g
        WHERE g."customerId"::text = u.id::text OR (cr.id IS NOT NULL AND g."customerId"::text = cr.id::text)
     )
   ORDER BY u."createdAt"
`;

function saveReport(report: unknown, run: boolean): string {
  const name = `clinic-own-clients-${run ? 'done' : 'report'}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  for (const dir of [process.cwd(), os.tmpdir()]) {
    try {
      const file = path.join(dir, name);
      fs.writeFileSync(file, JSON.stringify(report, null, 2));
      return file;
    } catch {
      // read-only folder (container): try the next one
    }
  }
  return '(could not be saved)';
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--run');
  if (unknown.length) throw new Error(`Unknown argument: ${unknown.join(' ')}. Allowed: --run`);
  const run = args.includes('--run');

  const dataSource = new DataSource({ ...AppDataSource.options, logging: false, migrations: [] } as any);
  await dataSource.initialize();
  try {
    console.log(`\n${run ? 'APPLY' : 'REPORT ONLY (nothing is written)'}`);
    console.log(`Database: ${(dataSource.options as any).database} @ ${(dataSource.options as any).host}\n`);

    const totals = await dataSource.query(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE "isBeautyDoctorsClient")::int AS flagged FROM appointments`,
    );
    console.log(`Appointments: ${totals[0].total}, marked as Beauty Doctors client: ${totals[0].flagged}`);

    const candidates: any[] = await dataSource.query(CANDIDATES_SQL);
    console.log(`Patients that belong to a clinic and not to us: ${candidates.length}\n`);
    for (const c of candidates) {
      console.log(`  ${`${c.firstName || ''} ${c.lastName || ''}`.trim() || '(no name)'} | ${c.phone || '-'} | ${c.clinics || '-'} | ${c.appointments} appointment(s)`);
    }

    let changed = 0;
    if (run) {
      for (const c of candidates) {
        await dataSource.transaction(async (tx) => {
          const appointments: Array<{ id: string }> = await tx.query(
            `UPDATE appointments
                SET "isBeautyDoctorsClient" = false, "appointmentSource" = 'clinic_own', "representativeId" = NULL
              WHERE "clientId" = $1
            RETURNING id`,
            [c.id],
          );
          const ids = (Array.isArray(appointments[0]) ? (appointments[0] as any) : appointments).map((a: any) => a.id);
          await tx.query(
            `UPDATE users
                SET "isBeautyDoctorsMember" = false,
                    profile = (COALESCE(profile::jsonb, '{}'::jsonb)
                      || jsonb_build_object('clinicOwnClient', true, 'ownerClinicIds', $2::jsonb, 'returnedToClinicAt', to_jsonb(NOW()::text)))::json
              WHERE id = $1`,
            [c.id, JSON.stringify(c.clinicIds || [])],
          );
          if (c.recordId) {
            // Only automatic tasks can exist here (anything made by the team excluded this patient above).
            await tx.query(`DELETE FROM crm_actions WHERE "customerId"::text = $1`, [String(c.recordId)]);
            await tx.query(`DELETE FROM customer_records WHERE id::text = $1`, [String(c.recordId)]);
          }
          if (ids.length) {
            await tx.query(
              `UPDATE crm_actions SET status = 'cancelled'
                WHERE "relatedAppointmentId"::text = ANY($1) AND status IN ('pending', 'in_progress')`,
              [ids.map(String)],
            );
          }
        });
        changed++;
      }
    }

    console.log(`\n${run ? `Returned to their clinic: ${changed}` : 'Nothing was written. Add --run to apply.'}`);
    console.log(`Full list saved to: ${saveReport({ run, candidates }, run)}`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(`\nFAILED: ${error?.message || error}`);
  process.exit(1);
});
