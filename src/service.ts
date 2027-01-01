import * as z from 'zod/v4';
import { campaignService, campaignsOf } from './campaigns.ts';
import { companyService, findOrCreateCompany } from './companies.ts';
import { db, transaction } from './db.ts';
import { validationError } from './errors.ts';
import { defaultStatus, resolveStatus, statusService } from './statuses.ts';

export const ContactInput = z.object({
  name: z.string().min(1),
  email: z.email().optional(),
  email_verified: z.boolean().optional(),
  phone: z.string().optional(),
  role: z.string().optional(),
  company_name: z.string().trim().optional(),
  status: z.string().trim().min(1).optional().describe('One of the names from list_contact_statuses'),
});

export const ContactUpdateInput = ContactInput.extend({
  email: z.email().nullable(),
  phone: z.string().nullable(),
  role: z.string().nullable(),
  company_name: z.string().trim().nullable(),
  status: z.string().trim().min(1),
});

export const DealInput = z.object({
  contact_id: z.number().int(),
  title: z.string().min(1),
  value: z.number().nonnegative().default(0),
  stage: z.enum(['new', 'qualified', 'proposal', 'won', 'lost']).default('new'),
});

export const InteractionInput = z.object({
  contact_id: z.number().int(),
  deal_id: z.number().int().optional(),
  agent_id: z.string().default('agent'),
  type: z.enum(['email', 'call', 'note', 'task']),
  summary: z.string().min(1),
  next_step: z.string().optional(),
  due_date: z.string().optional(),
});

export const ContactSort = z.enum(['newest', 'surname', 'surname_desc', 'activity', 'activity_oldest']);

function validateVerification(email: string | null | undefined, verified: boolean | undefined) {
  if (verified && !email) {
    throw validationError('email_verified', 'An email address is required to mark it verified.');
  }
}

export const crmService = {
  ...companyService,
  ...statusService,
  ...campaignService,

  searchContacts(query?: string, status?: string, sort: z.infer<typeof ContactSort> = 'newest') {
    const order = ContactSort.parse(sort);
    const lastActivity = `(SELECT MAX(i.created_at) FROM interactions i WHERE i.contact_id = c.id)`;
    let sql = `
      SELECT c.*, co.name AS company_name, ${lastActivity} AS last_activity
      FROM contacts c 
      LEFT JOIN companies co ON c.company_id = co.id 
      WHERE 1=1
    `;
    const params: any[] = [];

    if (query) {
      sql += ` AND (c.name LIKE ? OR c.email LIKE ? OR co.name LIKE ?)`;
      const q = `%${query}%`;
      params.push(q, q, q);
    }
    if (status) {
      sql += ` AND c.status = ?`;
      params.push(resolveStatus(status));
    }
    const orders = {
      newest: 'c.created_at DESC',
      surname: 'contact_surname(c.name) COLLATE NOCASE ASC, c.name COLLATE NOCASE ASC',
      surname_desc: 'contact_surname(c.name) COLLATE NOCASE DESC, c.name COLLATE NOCASE ASC',
      activity: 'last_activity IS NULL, last_activity DESC, c.name COLLATE NOCASE ASC',
      activity_oldest: 'last_activity IS NULL, last_activity ASC, c.name COLLATE NOCASE ASC',
    };
    sql += ` ORDER BY ${orders[order]}, c.id ASC LIMIT 50`;
    return db.prepare(sql).all(...params);
  },

  /** Totals for the whole database, unlike the searches, which return at most 50 rows. */
  getCounts() {
    return db.prepare(`
      SELECT (SELECT COUNT(*) FROM contacts) AS contacts, (SELECT COUNT(*) FROM companies) AS companies,
        (SELECT COUNT(*) FROM campaigns) AS campaigns
    `).get();
  },

  getContactContext(contactId: number) {
    const contact = db
      .prepare(`SELECT c.*, co.name AS company_name, co.industry AS company_sector, co.website AS company_website, co.address AS company_address FROM contacts c LEFT JOIN companies co ON c.company_id = co.id WHERE c.id = ?`)
      .get(contactId);
    if (!contact) return null;

    const deals = db.prepare(`SELECT * FROM deals WHERE contact_id = ? ORDER BY updated_at DESC`).all(contactId);
    const interactions = db
      .prepare(`SELECT * FROM interactions WHERE contact_id = ? ORDER BY created_at DESC LIMIT 20`)
      .all(contactId);

    return { contact, deals, interactions, campaigns: campaignsOf('individual', contactId) };
  },

  upsertContact(raw: z.input<typeof ContactInput>) {
    const data = ContactInput.parse(raw);
    validateVerification(data.email, data.email_verified);
    const verified = data.email_verified === undefined ? null : Number(data.email_verified);

    return transaction(() => {
      const status = data.status === undefined ? null : resolveStatus(data.status);
      const companyId = findOrCreateCompany(data.company_name);
      return db.prepare(`
        INSERT INTO contacts (company_id, name, email, phone, role, status, email_verified)
        VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, 0))
        ON CONFLICT(email) DO UPDATE SET
          name = excluded.name,
          phone = COALESCE(excluded.phone, contacts.phone),
          role = COALESCE(excluded.role, contacts.role),
          company_id = COALESCE(excluded.company_id, contacts.company_id),
          status = COALESCE(?, contacts.status),
          email_verified = COALESCE(?, contacts.email_verified)
        RETURNING *
      `).get(companyId, data.name, data.email ?? null, data.phone ?? null, data.role ?? null, status ?? defaultStatus(), verified, status, verified);
    });
  },

  updateContact(contactId: number, raw: z.input<typeof ContactUpdateInput>) {
    const data = ContactUpdateInput.parse(raw);
    validateVerification(data.email, data.email_verified);

    return transaction(() => {
      const current = db.prepare('SELECT email, email_verified FROM contacts WHERE id = ?').get(contactId);
      if (!current) return null;
      const companyId = findOrCreateCompany(data.company_name);
      const verified = data.email !== current.email ? 0
        : data.email_verified === undefined ? current.email_verified : Number(data.email_verified);
      return db.prepare(`
        UPDATE contacts SET name = ?, email = ?, phone = ?, role = ?, company_id = ?, status = ?, email_verified = ?
        WHERE id = ? RETURNING *
      `).get(data.name, data.email, data.phone, data.role, companyId, resolveStatus(data.status), verified, contactId) ?? null;
    });
  },

  /** Also deletes the contact's deals and interactions, through their foreign keys. */
  deleteContact(contactId: number) {
    return db.prepare('DELETE FROM contacts WHERE id = ? RETURNING *').get(contactId) ?? null;
  },

  listOpenDeals() {
    return db.prepare(`
      SELECT * FROM deals
      WHERE stage IN ('new', 'qualified', 'proposal')
      ORDER BY updated_at DESC, id DESC
    `).all();
  },

  createDeal(raw: z.input<typeof DealInput>) {
    const data = DealInput.parse(raw);
    const contact = db.prepare(`SELECT company_id FROM contacts WHERE id = ?`).get(data.contact_id) as

      | { company_id: number | null }
      | undefined;
    if (!contact) throw new Error(`Contact ${data.contact_id} not found`);

    return db
      .prepare(`INSERT INTO deals (contact_id, company_id, title, value, stage) VALUES (?, ?, ?, ?, ?) RETURNING *`)
      .get(data.contact_id, contact.company_id, data.title, data.value, data.stage);
  },

  updateDealStage(dealId: number, stage: z.infer<typeof DealInput>['stage']) {
    const validStage = DealInput.shape.stage.parse(stage);
    const updated = db
      .prepare(`UPDATE deals SET stage = ?, updated_at = datetime('now') WHERE id = ? RETURNING *`)
      .get(validStage, dealId);
    if (!updated) throw new Error(`Deal ${dealId} not found`);
    return updated;
  },

  logInteraction(raw: z.input<typeof InteractionInput>) {
    const data = InteractionInput.parse(raw);
    return db
      .prepare(
        `INSERT INTO interactions (contact_id, deal_id, agent_id, type, summary, next_step, due_date)
         VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`
      )
      .get(
        data.contact_id,
        data.deal_id ?? null,
        data.agent_id,
        data.type,
        data.summary,
        data.next_step ?? null,
        data.due_date ?? null
      );
  },

  getOpenTasks() {
    return db
      .prepare(
        `SELECT i.*, c.name AS contact_name, c.email AS contact_email
         FROM interactions i
         JOIN contacts c ON i.contact_id = c.id
         WHERE i.type = 'task' OR i.next_step IS NOT NULL
         ORDER BY i.due_date ASC NULLS LAST, i.created_at DESC
         LIMIT 50`
      )
      .all();
  },
};
