import * as z from 'zod/v4';
import { db } from './db.ts';

export const ContactInput = z.object({
  name: z.string().min(1),
  email: z.email().optional(),
  phone: z.string().optional(),
  role: z.string().optional(),
  company_name: z.string().optional(),
  status: z.enum(['lead', 'active', 'churned']).optional(),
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

export const crmService = {
  searchContacts(query?: string, status?: string) {
    let sql = `
      SELECT c.*, co.name AS company_name 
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
      params.push(status);
    }
    sql += ` ORDER BY c.created_at DESC LIMIT 50`;
    return db.prepare(sql).all(...params);
  },

  getContactContext(contactId: number) {
    const contact = db
      .prepare(`SELECT c.*, co.name AS company_name FROM contacts c LEFT JOIN companies co ON c.company_id = co.id WHERE c.id = ?`)
      .get(contactId);
    if (!contact) return null;

    const deals = db.prepare(`SELECT * FROM deals WHERE contact_id = ? ORDER BY updated_at DESC`).all(contactId);
    const interactions = db
      .prepare(`SELECT * FROM interactions WHERE contact_id = ? ORDER BY created_at DESC LIMIT 20`)
      .all(contactId);

    return { contact, deals, interactions };
  },

  upsertContact(raw: z.input<typeof ContactInput>) {
    const data = ContactInput.parse(raw);
    let companyId: number | null = null;

    if (data.company_name) {
      db.prepare(`
        INSERT INTO companies (name)
        SELECT ? WHERE NOT EXISTS (SELECT 1 FROM companies WHERE name = ?)
      `).run(data.company_name, data.company_name);
      const co = db.prepare(`SELECT id FROM companies WHERE name = ? ORDER BY id LIMIT 1`).get(data.company_name) as { id: number };
      companyId = co.id;
    }

    const stmt = db.prepare(`
      INSERT INTO contacts (company_id, name, email, phone, role, status)
      VALUES (?, ?, ?, ?, ?, COALESCE(?, 'lead'))
      ON CONFLICT(email) DO UPDATE SET
        name = excluded.name,
        phone = COALESCE(excluded.phone, contacts.phone),
        role = COALESCE(excluded.role, contacts.role),
        company_id = COALESCE(excluded.company_id, contacts.company_id),
        status = COALESCE(?, contacts.status)
      RETURNING *
    `);
    return stmt.get(companyId, data.name, data.email ?? null, data.phone ?? null, data.role ?? null, data.status ?? null, data.status ?? null);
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
