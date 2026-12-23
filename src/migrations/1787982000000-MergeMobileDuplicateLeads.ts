import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Client list 22/12 #35: one card per person. A form whose mobile matches an existing card
 * is now attached to that card; this merges the duplicates created before that rule
 * (e.g. "Tonia Vasilaki" / "ANTONIA", same mobile).
 *
 * Cards are grouped by Greek mobile number (digits only, last 10, starting with 69):
 *  - the OLDEST card is kept; form history of all cards is combined (once per submission);
 *  - status: Customer (converted) if any card is a customer, otherwise the most advanced
 *    open status of the group, otherwise the kept card's;
 *  - empty fields of the kept card (email, last name, owner, dates) are filled from the others;
 *    different emails of the other cards are stored in metadata.otherEmails;
 *  - tasks, CRM actions, communication logs, tags, owners, clinics and clinic statuses move
 *    to the kept card;
 *  - the other cards are soft-deleted with status 'merged' and metadata.mergedIntoLeadId.
 *
 * Not merged (only logged): numbers that are clearly not real (one digit repeated) and
 * groups of more than 5 cards, which need a look by hand.
 *
 * Idempotent (merged cards are excluded). down() is a no-op: merged cards stay soft-deleted
 * and traceable through metadata.mergedIntoLeadId.
 */
export class MergeMobileDuplicateLeads1787982000000 implements MigrationInterface {
  name = 'MergeMobileDuplicateLeads1787982000000';

  private static readonly MAX_GROUP = 5;
  private static readonly RANK: Record<string, number> = {
    new: 0,
    contacted: 1,
    follow_up: 2,
    qualified: 3,
    appointment_scheduled: 4,
  };
  private static readonly KEY_SQL = `RIGHT(regexp_replace(COALESCE("phone", ''), '[^0-9]', '', 'g'), 10)`;

  public async up(queryRunner: QueryRunner): Promise<void> {
    const KEY = MergeMobileDuplicateLeads1787982000000.KEY_SQL;
    const groups: Array<{ key: string; c: string }> = await queryRunner.query(`
      SELECT ${KEY} AS key, COUNT(*) AS c
      FROM "leads"
      WHERE "deletedAt" IS NULL AND LOWER("status") <> 'merged'
        AND LENGTH(regexp_replace(COALESCE("phone", ''), '[^0-9]', '', 'g')) >= 10
        AND ${KEY} LIKE '69%'
      GROUP BY ${KEY}
      HAVING COUNT(*) > 1
    `);

    const has = {
      crmCustomer: await this.tableHasColumn(queryRunner, 'crm_actions', 'customerId'),
      crmRelated: await this.tableHasColumn(queryRunner, 'crm_actions', 'relatedLeadId'),
      commRelated: await this.tableHasColumn(queryRunner, 'communication_logs', 'relatedLeadId'),
      tags: await this.tableHasColumn(queryRunner, 'lead_tags', 'leadId'),
      owners: await this.tableHasColumn(queryRunner, 'lead_owners', 'leadId'),
      clinics: await this.tableHasColumn(queryRunner, 'lead_clinics', 'leadId'),
      clinicStatuses: await this.tableHasColumn(queryRunner, 'lead_clinic_statuses', 'leadId'),
    };
    const emailNullable = await this.columnIsNullable(queryRunner, 'leads', 'email');

    let mergedGroups = 0;
    let mergedCards = 0;
    const skipped: string[] = [];
    for (const { key } of groups) {
      if (/(\d)\1{7,}/.test(key)) {
        skipped.push(`${key} (not a real number)`);
        continue;
      }
      const rows: any[] = await queryRunner.query(
        `SELECT * FROM "leads"
         WHERE "deletedAt" IS NULL AND LOWER("status") <> 'merged'
           AND LENGTH(regexp_replace(COALESCE("phone", ''), '[^0-9]', '', 'g')) >= 10
           AND ${KEY} = $1
         ORDER BY "createdAt" ASC, "id" ASC`,
        [key],
      );
      if (rows.length < 2) continue;
      if (rows.length > MergeMobileDuplicateLeads1787982000000.MAX_GROUP) {
        skipped.push(`${key} (${rows.length} cards)`);
        continue;
      }
      await this.mergeGroup(queryRunner, rows, has, emailNullable);
      mergedGroups++;
      mergedCards += rows.length - 1;
    }

    console.log(`[MergeMobileDuplicateLeads] merged ${mergedCards} duplicate card(s) into ${mergedGroups} card(s)`);
    if (skipped.length > 0) {
      console.log(`[MergeMobileDuplicateLeads] not merged, check by hand: ${skipped.join(', ')}`);
    }
  }

  public async down(): Promise<void> {
    // Data merge is not reversed (see class comment).
  }

  // ─── helpers ────────────────────────────────────────────────────────────

  private async tableHasColumn(qr: QueryRunner, table: string, column: string): Promise<boolean> {
    const rows = await qr.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
      [table, column],
    );
    return rows.length > 0;
  }

  private async columnIsNullable(qr: QueryRunner, table: string, column: string): Promise<boolean> {
    const rows = await qr.query(
      `SELECT is_nullable FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
      [table, column],
    );
    return rows.length > 0 && String(rows[0].is_nullable).toUpperCase() === 'YES';
  }

  private time(v: any): number {
    if (!v) return 0;
    const t = new Date(v).getTime();
    return Number.isFinite(t) ? t : 0;
  }

  private submittedAt(lead: any): number {
    return this.time(lead.lastMetaFormSubmittedAt) || this.time(lead.createdAt);
  }

  private meta(lead: any): any {
    const m = lead.metadata;
    if (!m) return {};
    if (typeof m === 'string') {
      try {
        return JSON.parse(m) || {};
      } catch {
        return {};
      }
    }
    return m;
  }

  private filled(v: any): boolean {
    return v !== null && v !== undefined && String(v).trim() !== '';
  }

  /** The card's submissions: its stored form history, or one entry built from its columns. */
  private historyOf(lead: any): any[] {
    const m = this.meta(lead);
    if (Array.isArray(m.formHistory) && m.formHistory.length > 0) return m.formHistory;
    return [
      {
        formId: lead.facebookFormId || undefined,
        formName:
          lead.lastMetaFormName || (lead.facebookFormId ? `Facebook Form ${lead.facebookFormId}` : 'Initial entry'),
        adName: lead.facebookAdName || undefined,
        facebookLeadId: lead.facebookLeadId || undefined,
        submittedAt: lead.lastMetaFormSubmittedAt || lead.createdAt,
        firstName: lead.firstName || undefined,
        lastName: lead.lastName || undefined,
        email: lead.email || undefined,
        phone: lead.phone || undefined,
        source: lead.source || undefined,
        leadData: lead.facebookLeadData || undefined,
      },
    ];
  }

  private async mergeGroup(qr: QueryRunner, rows: any[], has: Record<string, boolean>, emailNullable: boolean): Promise<void> {
    const RANK = MergeMobileDuplicateLeads1787982000000.RANK;
    const keep = rows[0];
    const dups = rows.slice(1);
    const dupIds: string[] = dups.map((d) => d.id);
    const newest = rows.reduce((a, b) => (this.submittedAt(b) > this.submittedAt(a) ? b : a), keep);

    // Form history: every submission once, oldest first
    const seen = new Set<string>();
    const history: any[] = [];
    for (const lead of rows) {
      for (const entry of this.historyOf(lead)) {
        if (!entry) continue;
        const key = entry.facebookLeadId
          ? `fb:${entry.facebookLeadId}`
          : `f:${entry.formId || entry.formName || ''}:${this.time(entry.submittedAt)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        history.push(entry);
      }
    }
    history.sort((a, b) => this.time(a.submittedAt) - this.time(b.submittedAt));

    // Status: a customer stays a customer; otherwise the most advanced open status
    const statuses = rows.map((r) => String(r.status || 'new').toLowerCase());
    let status = statuses[0];
    if (statuses.includes('converted')) {
      status = 'converted';
    } else {
      let best = -1;
      for (const s of statuses) {
        if (RANK[s] !== undefined && RANK[s] > best) {
          best = RANK[s];
          status = s;
        }
      }
    }

    // Email: the kept card's; an empty one is filled from a duplicate, which gives it up first
    const norm = (e: any) => String(e || '').trim().toLowerCase();
    let email = keep.email;
    let emailDonorId: string | null = null;
    if (!this.filled(keep.email) && emailNullable) {
      const donor = dups.find((d) => this.filled(d.email));
      if (donor) {
        email = String(donor.email).trim();
        emailDonorId = donor.id;
      }
    }
    const otherEmails = [...new Set(dups.map((d) => norm(d.email)).filter((e) => e && e !== norm(email)))];

    // Metadata: duplicates' keys fill gaps, the kept card's keys win
    const keepMeta = this.meta(keep);
    const dupMetas = dups.map((d) => this.meta(d));
    const baseMeta: any = {};
    for (const dm of dupMetas) Object.assign(baseMeta, dm);
    const currentFbId = keep.facebookLeadId || newest.facebookLeadId || null;
    const previousFbIds = new Set<string>();
    for (const m of [keepMeta, ...dupMetas]) {
      for (const id of Array.isArray(m.previousFacebookLeadIds) ? m.previousFacebookLeadIds : []) if (id) previousFbIds.add(String(id));
    }
    for (const lead of rows) if (lead.facebookLeadId) previousFbIds.add(String(lead.facebookLeadId));
    for (const h of history) if (h?.facebookLeadId) previousFbIds.add(String(h.facebookLeadId));
    if (currentFbId) previousFbIds.delete(String(currentFbId));

    const lastSubmitted = new Date(this.submittedAt(newest));
    const metadata: any = {
      ...baseMeta,
      ...keepMeta,
      formHistory: history,
      previousFacebookLeadIds: [...previousFbIds],
      mergedDuplicateLeadIds: [...new Set([...(keepMeta.mergedDuplicateLeadIds || []), ...dupIds])],
      mergedDuplicatesAt: new Date().toISOString(),
    };
    delete metadata.mergedIntoLeadId;
    delete metadata.mergedAt;
    delete metadata.mergedReason;
    if (otherEmails.length > 0) {
      metadata.otherEmails = [...new Set([...(Array.isArray(keepMeta.otherEmails) ? keepMeta.otherEmails : []), ...otherEmails])];
    }
    if (history.length > 1) {
      metadata.isRepeat = true;
      metadata.reInquiry = true;
      metadata.reInquiryCount = Math.max(Number(keepMeta.reInquiryCount || 0), history.length - 1);
      metadata.lastReInquiryDate = lastSubmitted.toISOString();
    }

    const dupNotes = dups
      .filter((d) => this.filled(d.notes))
      .map((d) => `[Merged duplicate card created ${new Date(d.createdAt).toISOString().slice(0, 10)}]: ${d.notes}`);
    const notes = [keep.notes, ...dupNotes].filter((n) => this.filled(n)).join('\n\n') || null;

    const firstFilled = (field: string) => {
      for (const l of rows) if (this.filled(l[field])) return l[field];
      return keep[field] ?? null;
    };
    const maxTime = (field: string) => {
      let best: any = null;
      for (const l of rows) if (l[field] && (!best || this.time(l[field]) > this.time(best))) best = l[field];
      return best;
    };
    const keepNameUsable = this.filled(keep.firstName) && keep.firstName !== 'Facebook';
    const namedCard = keepNameUsable ? keep : rows.find((l) => this.filled(l.firstName) && l.firstName !== 'Facebook') || keep;

    if (emailDonorId) {
      const donor = dups.find((d) => d.id === emailDonorId);
      donor.metadata = { ...this.meta(donor), mergedEmail: donor.email };
      await qr.query(`UPDATE "leads" SET "email" = NULL WHERE "id" = $1`, [emailDonorId]);
    }

    await qr.query(
      `UPDATE "leads" SET
         "status" = $2,
         "email" = $3,
         "firstName" = $4,
         "lastName" = $5,
         "assignedSalesId" = $6,
         "lastMetaFormSubmittedAt" = $7,
         "lastMetaFormName" = $8,
         "facebookLeadId" = $9,
         "facebookFormId" = $10,
         "notes" = $11,
         "metadata" = $12::json,
         "convertedAt" = $13,
         "lastContactedAt" = $14,
         "scheduledAt" = $15,
         "estimatedValue" = $16,
         "updatedAt" = now()
       WHERE "id" = $1`,
      [
        keep.id,
        status,
        email,
        namedCard.firstName,
        this.filled(namedCard.lastName) ? namedCard.lastName : firstFilled('lastName'),
        firstFilled('assignedSalesId'),
        maxTime('lastMetaFormSubmittedAt'),
        this.filled(newest.lastMetaFormName) ? newest.lastMetaFormName : firstFilled('lastMetaFormName'),
        currentFbId,
        firstFilled('facebookFormId'),
        notes,
        JSON.stringify(metadata),
        status === 'converted' ? firstFilled('convertedAt') || new Date() : keep.convertedAt ?? null,
        maxTime('lastContactedAt'),
        firstFilled('scheduledAt'),
        firstFilled('estimatedValue'),
      ],
    );

    // Move everything that hangs off the duplicates
    await qr.query(`UPDATE "tasks" SET "customerId" = $1 WHERE "customerId"::text = ANY($2::text[])`, [keep.id, dupIds]);
    if (has.crmCustomer) {
      await qr.query(`UPDATE "crm_actions" SET "customerId" = $1 WHERE "customerId"::text = ANY($2::text[])`, [keep.id, dupIds]);
    }
    if (has.crmRelated) {
      await qr.query(`UPDATE "crm_actions" SET "relatedLeadId" = $1 WHERE "relatedLeadId"::text = ANY($2::text[])`, [keep.id, dupIds]);
    }
    if (has.commRelated) {
      await qr.query(`UPDATE "communication_logs" SET "relatedLeadId" = $1 WHERE "relatedLeadId"::text = ANY($2::text[])`, [keep.id, dupIds]);
    }
    for (const [enabled, table, other] of [
      [has.tags, 'lead_tags', 'tagId'],
      [has.owners, 'lead_owners', 'userId'],
      [has.clinics, 'lead_clinics', 'clinicId'],
    ] as Array<[boolean, string, string]>) {
      if (!enabled) continue;
      await qr.query(
        `INSERT INTO "${table}" ("leadId", "${other}")
         SELECT DISTINCT $1::uuid, t."${other}" FROM "${table}" t
         WHERE t."leadId"::text = ANY($2::text[])
           AND NOT EXISTS (SELECT 1 FROM "${table}" x WHERE x."leadId" = $1::uuid AND x."${other}" = t."${other}")`,
        [keep.id, dupIds],
      );
      await qr.query(`DELETE FROM "${table}" WHERE "leadId"::text = ANY($1::text[])`, [dupIds]);
    }
    if (has.clinicStatuses) {
      // One status row per clinic: keep the kept card's, move the duplicates' others
      await qr.query(
        `UPDATE "lead_clinic_statuses" s SET "leadId" = $1
         WHERE s."leadId"::text = ANY($2::text[])
           AND NOT EXISTS (SELECT 1 FROM "lead_clinic_statuses" x WHERE x."leadId" = $1 AND x."clinicId" = s."clinicId")
           AND s."id" = (SELECT y."id" FROM "lead_clinic_statuses" y
                         WHERE y."leadId"::text = ANY($2::text[]) AND y."clinicId" = s."clinicId"
                         ORDER BY y."updatedAt" DESC LIMIT 1)`,
        [keep.id, dupIds],
      );
      await qr.query(`DELETE FROM "lead_clinic_statuses" WHERE "leadId"::text = ANY($1::text[])`, [dupIds]);
    }

    // Retire the duplicates (soft delete, traceable)
    for (const d of dups) {
      const dm = { ...this.meta(d), mergedIntoLeadId: keep.id, mergedAt: new Date().toISOString(), mergedReason: 'mobile-duplicate' };
      await qr.query(
        `UPDATE "leads" SET "status" = 'merged', "metadata" = $2::json, "deletedAt" = now(), "updatedAt" = now() WHERE "id" = $1`,
        [d.id, JSON.stringify(dm)],
      );
    }
  }
}
