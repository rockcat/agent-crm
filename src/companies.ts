import * as z from 'zod/v4';
import { campaignsOf } from './campaigns.ts';
import { db, transaction } from './db.ts';
import { ConflictError } from './errors.ts';

function withScheme(website: string) {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(website) ? website : `https://${website}`;
}

function isWebsite(website: string) {
  if (!URL.canParse(website)) return false;
  const { protocol, hostname } = new URL(website);
  return ['http:', 'https:'].includes(protocol) && hostname.includes('.');
}

const text = z.string().trim().min(1);

export const CompanyInput = z.object({
  name: text.max(200),
  website: text.overwrite(withScheme).refine(isWebsite, 'Enter a website such as example.com.').nullable().optional()
    .describe('Web address; https:// is added when no scheme is given'),
  address: text.nullable().optional().describe('Postal address, may span several lines'),
  sector: text.nullable().optional(),
});

export const CompanyUpdateInput = CompanyInput.partial();
export const CompanySectorInput = z.object({ sector: text.nullable() });

const COMPANY_FIELDS = `
  co.id, co.name, co.website, co.address, co.industry AS sector, co.created_at,
  (SELECT COUNT(*) FROM contacts c WHERE c.company_id = co.id) AS contact_count
`;

function findCompany(companyId: number) {
  return db.prepare(`SELECT ${COMPANY_FIELDS} FROM companies co WHERE co.id = ?`).get(companyId) ?? null;
}

function assertNameAvailable(name: string) {
  if (db.prepare('SELECT 1 FROM companies WHERE name = ?').get(name)) {
    throw new ConflictError(`A company named "${name}" already exists.`);
  }
}

export function findOrCreateCompany(name: string | null | undefined) {
  if (!name) return null;
  db.prepare(`
    INSERT INTO companies (name)
    SELECT ? WHERE NOT EXISTS (SELECT 1 FROM companies WHERE name = ?)
  `).run(name, name);
  const company = db.prepare(`SELECT id FROM companies WHERE name = ? ORDER BY id LIMIT 1`).get(name) as { id: number };
  return company.id;
}

export const companyService = {
  searchCompanies(query = '') {
    const like = `%${query}%`;
    return db.prepare(`
      SELECT ${COMPANY_FIELDS} FROM companies co
      WHERE co.name LIKE ? OR co.website LIKE ? OR co.address LIKE ? OR co.industry LIKE ?
      ORDER BY co.name COLLATE NOCASE, co.id LIMIT 50
    `).all(like, like, like, like);
  },

  getCompanyContext(companyId: number) {
    const company = findCompany(companyId);
    if (!company) return null;
    const contacts = db.prepare(`
      SELECT id, name, email, phone, role, status FROM contacts WHERE company_id = ? ORDER BY name COLLATE NOCASE, id
    `).all(companyId);
    const deals = db.prepare(`
      SELECT d.*, c.name AS contact_name FROM deals d LEFT JOIN contacts c ON c.id = d.contact_id
      WHERE d.company_id = ? ORDER BY d.updated_at DESC, d.id DESC
    `).all(companyId);
    return { company, contacts, deals, campaigns: campaignsOf('organisation', companyId) };
  },

  createCompany(raw: z.input<typeof CompanyInput>) {
    const data = CompanyInput.parse(raw);
    return transaction(() => {
      assertNameAvailable(data.name);
      const { lastInsertRowid } = db.prepare('INSERT INTO companies (name, website, address, industry) VALUES (?, ?, ?, ?)')
        .run(data.name, data.website ?? null, data.address ?? null, data.sector ?? null);
      return findCompany(Number(lastInsertRowid));
    });
  },

  /** Changes only the fields given; null clears a field. */
  updateCompany(companyId: number, raw: z.input<typeof CompanyUpdateInput>) {
    const data = CompanyUpdateInput.parse(raw);
    return transaction(() => {
      const current = findCompany(companyId);
      if (!current) return null;
      if (data.name !== undefined && data.name !== current.name) assertNameAvailable(data.name);
      const next = { ...current, ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) };
      db.prepare('UPDATE companies SET name = ?, website = ?, address = ?, industry = ? WHERE id = ?')
        .run(next.name, next.website, next.address, next.sector, companyId);
      return findCompany(companyId);
    });
  },

  /** Only companies without contacts can be deleted. */
  deleteCompany(companyId: number) {
    return transaction(() => {
      const company = findCompany(companyId);
      if (!company) return null;
      if (company.contact_count) {
        throw new ConflictError(`"${company.name}" still has contacts. Move or delete them first.`);
      }
      // Deals of contacts who have since moved follow their contact, or the delete would cascade to them.
      db.prepare(`
        UPDATE deals SET company_id = (SELECT c.company_id FROM contacts c WHERE c.id = deals.contact_id) WHERE company_id = ?
      `).run(companyId);
      db.prepare('DELETE FROM companies WHERE id = ?').run(companyId);
      return company;
    });
  },

  updateCompanySector(companyId: number, raw: z.input<typeof CompanySectorInput>) {
    return companyService.updateCompany(companyId, CompanySectorInput.parse(raw));
  },
};
