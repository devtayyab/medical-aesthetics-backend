/**
 * Makes every client who has an appointment findable in the CRM (Leads / Customers).
 *
 * Both lists are lists of CRM cards (rows of "leads"); Customers = cards with status "converted".
 * A client account without a card (registered and booked online, booked by staff as a new
 * person, entered by hand) could not be found by name, mobile or email, and a client whose
 * card was not matched when the visit was completed stayed out of Customers.
 *
 * For each client account (role client, not anonymised) that has at least one appointment
 * which is NOT a clinic's own appointment:
 *   - the card is looked up by its link to the account, then by email, then by full mobile
 *     (merged and deleted cards are never used);
 *   - card found, client has a completed visit, card is not "converted"  -> "converted";
 *   - card found, client has a booked (pending / confirmed) appointment and the card is still
 *     new / contacted                                                   -> "appointment_scheduled";
 *   - card found by email / mobile only                                 -> the link to the account is stored;
 *   - no card: one is created, status "converted" (completed visit), "appointment_scheduled"
 *     (booked appointment) or "contacted" (only cancelled / no-show appointments).
 *
 * With --include-records, client accounts that have a customer record but no appointment and
 * no card (entered by hand in the past) also get a "contacted" card. A clinic's own patients
 * (profile.clinicOwnClient) are never included.
 *
 * Safe to run more than once: a second run finds the cards created by the first.
 * DRY RUN by default: prints what it would change and writes nothing.
 *
 *   npx ts-node -r tsconfig-paths/register src/scripts/backfill-crm-cards.ts
 *   npx ts-node -r tsconfig-paths/register src/scripts/backfill-crm-cards.ts --apply
 *   npx ts-node -r tsconfig-paths/register src/scripts/backfill-crm-cards.ts --include-records --apply
 */
import AppDataSource from '../config/data-source';
import { phoneMatchKey } from '../common/utils/phone.util';
import { isPlaceholderEmail } from '../modules/notifications/utils/notification-format.util';

const cleanEmail = (email?: string | null) =>
  email && !isPlaceholderEmail(email) ? String(email).trim().toLowerCase() : '';

const OPEN_STATUSES = ['new', 'contacted', 'follow_up', 'qualified', 'in_conversation'];

async function main() {
  const apply = process.argv.includes('--apply');
  const includeRecords = process.argv.includes('--include-records');

  AppDataSource.setOptions({ logging: false });
  await AppDataSource.initialize();

  try {
    console.log(`Mode: ${apply ? 'APPLY (writing)' : 'DRY RUN (no changes)'}${includeRecords ? ', including customer records without appointments' : ''}`);

    const clients: any[] = await AppDataSource.query(
      `SELECT u.id::text AS id, u."firstName", u."lastName", u.email, u.phone,
              COALESCE(ap.completed, 0)::int AS completed,
              COALESCE(ap.active, 0)::int AS active,
              COALESCE(ap.total, 0)::int AS total,
              ap.first_completed,
              (SELECT cr."assignedSalespersonId" FROM customer_records cr
                WHERE cr."customerId" = u.id ORDER BY cr."updatedAt" DESC LIMIT 1) AS salesperson_id,
              EXISTS (SELECT 1 FROM customer_records cr WHERE cr."customerId" = u.id) AS has_record
         FROM users u
         LEFT JOIN (
           SELECT a."clientId",
                  COUNT(*) AS total,
                  SUM(CASE WHEN UPPER(a.status::text) IN ('COMPLETED', 'EXECUTED') THEN 1 ELSE 0 END) AS completed,
                  SUM(CASE WHEN UPPER(a.status::text) IN ('PENDING', 'PENDING_PAYMENT', 'CONFIRMED', 'ARRIVED', 'IN_PROGRESS') THEN 1 ELSE 0 END) AS active,
                  MIN(CASE WHEN UPPER(a.status::text) IN ('COMPLETED', 'EXECUTED') THEN a."startTime" END) AS first_completed
             FROM appointments a
            WHERE COALESCE(a."appointmentSource"::text, '') <> 'clinic_own'
              AND UPPER(a.status::text) <> 'DELETED'
            GROUP BY a."clientId"
         ) ap ON ap."clientId" = u.id
        WHERE LOWER(u.role::text) = 'client'
          AND COALESCE(u.email, '') NOT LIKE '%@anonymized.local'
          AND COALESCE(u.profile::jsonb ->> 'clinicOwnClient', 'false') <> 'true'
          AND (ap.total > 0 OR EXISTS (SELECT 1 FROM customer_records cr WHERE cr."customerId" = u.id))`,
    );
    console.log(`Client accounts with an appointment or a customer record: ${clients.length}`);

    const leads: any[] = await AppDataSource.query(
      `SELECT l.id::text AS id, l.status, l.email, l.phone, l."deletedAt" AS deleted_at,
              l.metadata::jsonb ->> 'convertedToUserId' AS conv_uid,
              l.metadata::jsonb ->> 'convertedToCustomerId' AS conv_cid,
              l.metadata::jsonb ->> 'existingCustomerId' AS exist_cid
         FROM leads l
        ORDER BY COALESCE(l."lastMetaFormSubmittedAt", l."createdAt") DESC`,
    );

    // leads.email is unique in the database, deleted and merged cards included
    const usedEmails = new Set<string>();
    // Newest card first, so the first card stored for a key is the one the live code would pick.
    const byId = new Map<string, any>();
    const byLink = new Map<string, any>();
    const byEmail = new Map<string, any>();
    const byPhone = new Map<string, any>();
    const remember = (map: Map<string, any>, key: string, lead: any) => {
      if (key && !map.has(key)) map.set(key, lead);
    };
    for (const lead of leads) {
      if (lead.email) usedEmails.add(String(lead.email).trim().toLowerCase());
      if (lead.deleted_at || lead.status === 'merged') continue;
      byId.set(lead.id, lead);
      for (const linked of [lead.conv_uid, lead.conv_cid, lead.exist_cid]) remember(byLink, String(linked || ''), lead);
      remember(byEmail, cleanEmail(lead.email), lead);
      remember(byPhone, phoneMatchKey(lead.phone), lead);
    }

    const toConvert = new Map<string, any>();
    const toBooked = new Map<string, any>();
    const toLink: Array<{ leadId: string; clientId: string }> = [];
    const toCreate: Array<{ client: any; status: string }> = [];
    let alreadyFine = 0;
    let skippedRecordsOnly = 0;

    for (const client of clients) {
      const name = `${client.firstName || ''} ${client.lastName || ''}`.trim() || client.id;
      const linked = byId.get(client.id) || byLink.get(client.id);
      const lead = linked || byEmail.get(cleanEmail(client.email)) || byPhone.get(phoneMatchKey(client.phone));

      if (!lead) {
        if (client.total === 0 && !includeRecords) {
          skippedRecordsOnly++;
          continue;
        }
        const status = client.completed > 0 ? 'converted' : client.active > 0 ? 'appointment_scheduled' : 'contacted';
        toCreate.push({ client, status });
        console.log(`create ${status} card for ${name} (${client.id})`);
        continue;
      }

      let changed = false;
      if (!linked && !lead.conv_uid && !toLink.some((l) => l.leadId === lead.id)) {
        toLink.push({ leadId: lead.id, clientId: client.id });
        changed = true;
      }
      if (client.completed > 0 && lead.status !== 'converted') {
        toConvert.set(lead.id, lead);
        toBooked.delete(lead.id);
        console.log(`card ${lead.id} of ${name}: ${lead.status} -> converted`);
        changed = true;
      } else if (client.completed === 0 && client.active > 0 && OPEN_STATUSES.includes(lead.status) && !toConvert.has(lead.id)) {
        toBooked.set(lead.id, lead);
        console.log(`card ${lead.id} of ${name}: ${lead.status} -> appointment_scheduled`);
        changed = true;
      }
      if (!changed) alreadyFine++;
    }

    console.log(`\nAlready correct: ${alreadyFine}`);
    console.log(`${toConvert.size} card(s) ${apply ? 'will be' : 'would be'} set to converted.`);
    console.log(`${toBooked.size} card(s) ${apply ? 'will be' : 'would be'} set to appointment_scheduled.`);
    console.log(`${toLink.length} card(s) ${apply ? 'will be' : 'would be'} linked to their client account.`);
    console.log(`${toCreate.length} card(s) ${apply ? 'will be' : 'would be'} created ` +
      `(converted: ${toCreate.filter((c) => c.status === 'converted').length}, ` +
      `appointment_scheduled: ${toCreate.filter((c) => c.status === 'appointment_scheduled').length}, ` +
      `contacted: ${toCreate.filter((c) => c.status === 'contacted').length}).`);
    if (!includeRecords) {
      console.log(`${skippedRecordsOnly} client(s) with a customer record but no appointment and no card were left alone (use --include-records).`);
    }

    if (!apply) {
      console.log('Dry run only. Re-run with --apply to write the changes.');
      return;
    }

    await AppDataSource.transaction(async (manager) => {
      if (toConvert.size > 0) {
        await manager.query(
          `UPDATE leads SET status = 'converted', "convertedAt" = COALESCE("convertedAt", NOW()), "updatedAt" = NOW() WHERE id = ANY($1::uuid[])`,
          [[...toConvert.keys()]],
        );
      }
      if (toBooked.size > 0) {
        await manager.query(
          `UPDATE leads SET status = 'appointment_scheduled', "updatedAt" = NOW() WHERE id = ANY($1::uuid[])`,
          [[...toBooked.keys()]],
        );
      }
      for (const link of toLink) {
        await manager.query(
          `UPDATE leads
              SET metadata = (COALESCE(metadata::jsonb, '{}'::jsonb) || jsonb_build_object('convertedToUserId', $2::text))::json
            WHERE id = $1::uuid`,
          [link.leadId, link.clientId],
        );
      }
      for (const { client, status } of toCreate) {
        let email: string | null = cleanEmail(client.email) || null;
        const meta: Record<string, any> = { convertedToUserId: client.id, backfilled: true, backfilledAt: new Date().toISOString() };
        if (email && usedEmails.has(email)) {
          meta.contactEmail = email;
          email = null;
        }
        if (email) usedEmails.add(email);
        await manager.query(
          `INSERT INTO leads (source, "firstName", "lastName", email, phone, status, "convertedAt", "assignedSalesId", metadata)
           VALUES ('platform', $1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            client.firstName || 'Client',
            client.lastName || null,
            email,
            client.phone || null,
            status,
            status === 'converted' ? client.first_completed || new Date() : null,
            client.salesperson_id || null,
            JSON.stringify(meta),
          ],
        );
      }
    });
    console.log(`Done: converted ${toConvert.size}, booked ${toBooked.size}, linked ${toLink.length}, created ${toCreate.length}.`);
  } finally {
    await AppDataSource.destroy();
  }
}

main().catch((err) => {
  console.error('Script failed:', err);
  process.exit(1);
});
