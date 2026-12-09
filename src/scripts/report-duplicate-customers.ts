/**
 * REPORT ONLY. Lists customer accounts that look like the same person because they share a
 * mobile number (last 10 digits) or a real email. Nothing is written to the database and
 * there is no --run option: merging accounts moves appointments, payments and logins, so it
 * is decided per group by a person after reading this report.
 *
 * For every group the report shows each account with what is attached to it (appointments,
 * payments, CRM record, assigned salesperson, last login) and suggests which account to keep:
 * the one that has logged in, else the one with the most appointments, else the oldest.
 *
 * Deleted (anonymised) accounts are ignored. A clinic's own patient is listed but flagged,
 * because it must not be merged into a BeautyDoctors customer without a decision.
 *
 *   node dist/scripts/report-duplicate-customers.js
 *
 * The full list is saved as JSON and CSV in the system temp folder (paths are printed).
 */
import 'reflect-metadata';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DataSource } from 'typeorm';
import AppDataSource from '../config/data-source';
import { PHONE_MATCH_DIGITS, phoneKeySql } from '../common/utils/phone.util';
import { isPlaceholderEmail } from '../modules/notifications/utils/notification-format.util';

const PHONE_KEY = phoneKeySql('u.phone');

const ACCOUNTS_SQL = `
  WITH clients AS (
    SELECT u.id,
           u."firstName", u."lastName", u.phone, u.email, u."createdAt", u."lastLoginAt",
           u."isBeautyDoctorsMember" AS member,
           COALESCE(u.profile::jsonb ->> 'clinicOwnClient', 'false') = 'true' AS clinic_own,
           CASE WHEN length(${PHONE_KEY}) = ${PHONE_MATCH_DIGITS} THEN ${PHONE_KEY} END AS phone_key,
           NULL::text AS email_key
      FROM users u
     WHERE u.role::text = 'client'
       AND COALESCE(u.email, '') NOT LIKE '%@anonymized.local'
  )
  SELECT c.*,
         (SELECT COUNT(*)::int FROM appointments a WHERE a."clientId" = c.id AND a.status::text <> 'DELETED') AS appointments,
         (SELECT COUNT(*)::int FROM appointments a WHERE a."clientId" = c.id
            AND a.status::text IN ('PENDING', 'CONFIRMED') AND a."startTime" > NOW()) AS upcoming,
         (SELECT COUNT(*)::int FROM payment_records p WHERE p."clientId" = c.id) AS payments,
         r.id AS record_id,
         TRIM(CONCAT(s."firstName", ' ', s."lastName")) AS salesperson
    FROM clients c
    LEFT JOIN customer_records r ON r."customerId" = c.id
    LEFT JOIN users s ON s.id = r."assignedSalespersonId"
   ORDER BY c."createdAt" ASC
`;

interface Account {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  createdAt: Date;
  lastLoginAt: Date | null;
  member: boolean;
  clinic_own: boolean;
  phone_key: string | null;
  email_key: string | null;
  appointments: number;
  upcoming: number;
  payments: number;
  record_id: string | null;
  salesperson: string | null;
}

/** Union-find: accounts linked by the same phone OR the same email end up in one group. */
function groupAccounts(accounts: Account[]): Account[][] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(x, root);
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const a of accounts) parent.set(a.id, a.id);

  const firstByKey = new Map<string, string>();
  for (const a of accounts) {
    for (const key of [a.phone_key ? `p:${a.phone_key}` : null, a.email_key ? `e:${a.email_key}` : null]) {
      if (!key) continue;
      const seen = firstByKey.get(key);
      if (seen) union(a.id, seen);
      else firstByKey.set(key, a.id);
    }
  }

  const groups = new Map<string, Account[]>();
  for (const a of accounts) {
    const root = find(a.id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(a);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

/** The account to keep: has logged in, then most appointments, then most payments, then oldest. */
function suggestKeeper(group: Account[]): Account {
  return [...group].sort((a, b) => {
    const login = Number(!!b.lastLoginAt) - Number(!!a.lastLoginAt);
    if (login) return login;
    if (b.appointments !== a.appointments) return b.appointments - a.appointments;
    if (b.payments !== a.payments) return b.payments - a.payments;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  })[0];
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function saveReports(groups: Array<{ group: number; reason: string; keep: string; accounts: Account[] }>): string[] {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const saved: string[] = [];
  const header = ['group', 'reason', 'suggestion', 'id', 'name', 'phone', 'email', 'createdAt', 'lastLoginAt', 'appointments', 'upcoming', 'payments', 'salesperson', 'clinicOwn'];
  const rows = groups.flatMap((g) =>
    g.accounts.map((a) => [
      g.group,
      g.reason,
      a.id === g.keep ? 'KEEP' : 'merge into KEEP',
      a.id,
      `${a.firstName || ''} ${a.lastName || ''}`.trim(),
      a.phone || '',
      a.email || '',
      a.createdAt ? new Date(a.createdAt).toISOString() : '',
      a.lastLoginAt ? new Date(a.lastLoginAt).toISOString() : '',
      a.appointments,
      a.upcoming,
      a.payments,
      a.salesperson || '',
      a.clinic_own ? 'yes' : '',
    ]),
  );
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
  for (const dir of [os.tmpdir(), process.cwd()]) {
    try {
      const base = path.join(dir, `duplicate-customers-${stamp}`);
      fs.writeFileSync(`${base}.json`, JSON.stringify(groups, null, 2), 'utf8');
      // BOM so Excel opens the Greek names correctly
      fs.writeFileSync(`${base}.csv`, `﻿${csv}`, 'utf8');
      saved.push(`${base}.json`, `${base}.csv`);
      break;
    } catch {
      // try the next folder
    }
  }
  return saved;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length) throw new Error(`This script takes no arguments (it never writes). Got: ${args.join(' ')}`);

  const dataSource = new DataSource({ ...AppDataSource.options, logging: false, migrations: [] } as any);
  await dataSource.initialize();
  try {
    console.log('\nREPORT ONLY (nothing is written)');
    console.log(`Database: ${(dataSource.options as any).database} @ ${(dataSource.options as any).host}\n`);

    const accounts: Account[] = await dataSource.query(ACCOUNTS_SQL);
    // Same rule as the rest of the platform for what counts as a real email
    for (const a of accounts) {
      a.email_key = isPlaceholderEmail(a.email) ? null : String(a.email).trim().toLowerCase();
    }
    console.log(`Customer accounts checked: ${accounts.length}`);
    const groups = groupAccounts(accounts).map((accountsOfGroup, index) => {
      const phones = new Set(accountsOfGroup.map((a) => a.phone_key).filter(Boolean));
      const emails = new Set(accountsOfGroup.map((a) => a.email_key).filter(Boolean));
      const samePhone = phones.size < accountsOfGroup.filter((a) => a.phone_key).length;
      const sameEmail = emails.size < accountsOfGroup.filter((a) => a.email_key).length;
      const reason = [samePhone ? 'same mobile' : '', sameEmail ? 'same email' : ''].filter(Boolean).join(' + ') || 'linked';
      return { group: index + 1, reason, keep: suggestKeeper(accountsOfGroup).id, accounts: accountsOfGroup };
    });

    const extra = groups.reduce((sum, g) => sum + g.accounts.length - 1, 0);
    console.log(`Duplicate groups: ${groups.length} (${extra} account(s) more than there are people)\n`);

    for (const g of groups) {
      console.log(`Group ${g.group} - ${g.reason}`);
      for (const a of g.accounts) {
        const name = `${a.firstName || ''} ${a.lastName || ''}`.trim() || '(no name)';
        const flags = [
          a.id === g.keep ? 'KEEP' : 'merge',
          a.lastLoginAt ? 'has logged in' : 'never logged in',
          a.clinic_own ? "CLINIC'S OWN PATIENT" : '',
          a.upcoming ? `${a.upcoming} upcoming` : '',
        ].filter(Boolean).join(', ');
        console.log(
          `  ${name} | ${a.phone || '-'} | ${a.email || '-'} | ${a.appointments} appointment(s), ${a.payments} payment(s) | ${a.salesperson || 'no salesperson'} | ${flags}`,
        );
      }
      console.log('');
    }

    const saved = saveReports(groups);
    console.log(saved.length ? `Full list saved to:\n  ${saved.join('\n  ')}` : 'The report files could not be saved.');
    console.log('\nNothing was written to the database.');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(`\nFAILED: ${error?.message || error}`);
  process.exit(1);
});
