/**
 * Puts every client who already has a completed visit into the CRM "Customers" list.
 *
 * The Customers list shows the CRM cards (leads) with status "converted". A card becomes
 * converted when a visit is completed, but until now only when the client already had a card.
 * Clients who registered and booked on their own, or whose card was not matched at the time,
 * completed (and paid) their visit without ever appearing in Customers.
 *
 * For each client account with a completed visit that is NOT a clinic's own appointment:
 *   - a card is found by its link to the account, then by email, then by phone:
 *       it is set to "converted" (merged cards are never touched);
 *   - no card exists: a converted card is created for the client.
 *
 * DRY RUN by default: prints what it would change and writes nothing.
 *
 *   npx ts-node -r tsconfig-paths/register src/scripts/backfill-converted-customers.ts
 *   npx ts-node -r tsconfig-paths/register src/scripts/backfill-converted-customers.ts --apply
 */
import AppDataSource from '../config/data-source';
import { phoneMatchKey } from '../common/utils/phone.util';
import { isPlaceholderEmail } from '../modules/notifications/utils/notification-format.util';

const cleanEmail = (email?: string | null) =>
  email && !isPlaceholderEmail(email) ? String(email).trim().toLowerCase() : '';

async function main() {
  const apply = process.argv.includes('--apply');

  AppDataSource.setOptions({ logging: false });
  await AppDataSource.initialize();

  try {
    console.log(`Mode: ${apply ? 'APPLY (writing)' : 'DRY RUN (no changes)'}`);

    const clients: any[] = await AppDataSource.query(
      `SELECT u.id::text AS id, u."firstName", u."lastName", u.email, u.phone,
              MIN(a."startTime") AS first_visit,
              (SELECT cr."assignedSalespersonId" FROM customer_records cr
                WHERE cr."customerId" = u.id ORDER BY cr."updatedAt" DESC LIMIT 1) AS salesperson_id
         FROM appointments a
         JOIN users u ON u.id = a."clientId"
        WHERE UPPER(a.status::text) IN ('COMPLETED', 'EXECUTED')
          AND a."appointmentSource" <> 'clinic_own'
          AND LOWER(u.role::text) = 'client'
        GROUP BY u.id`,
    );
    console.log(`Clients with a completed (non clinic-own) visit: ${clients.length}`);

    const leads: any[] = await AppDataSource.query(
      `SELECT l.id::text AS id, l.status, l.email, l.phone,
              l.metadata::jsonb ->> 'convertedToUserId' AS conv_uid,
              l.metadata::jsonb ->> 'convertedToCustomerId' AS conv_cid,
              l.metadata::jsonb ->> 'existingCustomerId' AS exist_cid
         FROM leads l
        WHERE l."deletedAt" IS NULL AND l.status <> 'merged'
        ORDER BY COALESCE(l."lastMetaFormSubmittedAt", l."createdAt") DESC`,
    );

    // Newest card first, so the first card stored for a key is the one the live code would pick.
    const byId = new Map<string, any>();
    const byLink = new Map<string, any>();
    const byEmail = new Map<string, any>();
    const byPhone = new Map<string, any>();
    const remember = (map: Map<string, any>, key: string, lead: any) => {
      if (key && !map.has(key)) map.set(key, lead);
    };
    for (const lead of leads) {
      byId.set(lead.id, lead);
      for (const linked of [lead.conv_uid, lead.conv_cid, lead.exist_cid]) remember(byLink, String(linked || ''), lead);
      remember(byEmail, cleanEmail(lead.email), lead);
      remember(byPhone, phoneMatchKey(lead.phone), lead);
    }

    const toConvert: any[] = [];
    const toCreate: any[] = [];
    let alreadyListed = 0;
    for (const client of clients) {
      const lead =
        byId.get(client.id) ||
        byLink.get(client.id) ||
        byEmail.get(cleanEmail(client.email)) ||
        byPhone.get(phoneMatchKey(client.phone));
      const name = `${client.firstName || ''} ${client.lastName || ''}`.trim() || client.id;
      if (!lead) {
        toCreate.push(client);
        console.log(`create converted card for ${name} (${client.id})`);
      } else if (lead.status !== 'converted') {
        if (!toConvert.some((l) => l.id === lead.id)) toConvert.push(lead);
        console.log(`card ${lead.id} of ${name}: ${lead.status} -> converted`);
      } else {
        alreadyListed++;
      }
    }

    console.log(`\nAlready in Customers: ${alreadyListed}`);
    console.log(`${toConvert.length} card(s) ${apply ? 'will be' : 'would be'} set to converted.`);
    console.log(`${toCreate.length} card(s) ${apply ? 'will be' : 'would be'} created.`);

    if (!apply) {
      console.log('Dry run only. Re-run with --apply to write the changes.');
      return;
    }

    await AppDataSource.transaction(async (manager) => {
      if (toConvert.length > 0) {
        await manager.query(
          `UPDATE leads SET status = 'converted', "convertedAt" = COALESCE("convertedAt", NOW()), "updatedAt" = NOW() WHERE id = ANY($1::uuid[])`,
          [toConvert.map((l) => l.id)],
        );
      }
      for (const client of toCreate) {
        await manager.query(
          `INSERT INTO leads (source, "firstName", "lastName", email, phone, status, "convertedAt", "assignedSalesId", metadata)
           VALUES ('platform', $1, $2, $3, $4, 'converted', $5, $6, $7)`,
          [
            client.firstName || 'Client',
            client.lastName || null,
            cleanEmail(client.email) ? client.email : null,
            client.phone || null,
            client.first_visit || new Date(),
            client.salesperson_id || null,
            JSON.stringify({ convertedToUserId: client.id, createdFromCompletedVisit: true, backfilled: true }),
          ],
        );
      }
    });
    console.log(`Updated ${toConvert.length} card(s), created ${toCreate.length} card(s).`);
  } finally {
    await AppDataSource.destroy();
  }
}

main().catch((err) => {
  console.error('Script failed:', err);
  process.exit(1);
});
