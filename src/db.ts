import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const dbPath = process.env.CRM_DB_PATH || path.resolve(process.cwd(), 'crm.db');
export const db = new DatabaseSync(dbPath);

db.function('contact_surname', { deterministic: true }, (name) =>
  typeof name === 'string' ? name.trim().split(/\s+/).at(-1) ?? '' : ''
);

db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    domain TEXT UNIQUE,
    industry TEXT,
    website TEXT,
    address TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    email TEXT UNIQUE,
    email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
    phone TEXT,
    role TEXT,
    status TEXT DEFAULT 'lead',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS deals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
    company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    value REAL DEFAULT 0,
    stage TEXT DEFAULT 'new',
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS interactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
    deal_id INTEGER REFERENCES deals(id) ON DELETE SET NULL,
    agent_id TEXT DEFAULT 'system',
    type TEXT NOT NULL,
    summary TEXT NOT NULL,
    next_step TEXT,
    due_date TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contact_statuses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    color TEXT NOT NULL DEFAULT 'gray',
    position INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    focus TEXT NOT NULL CHECK (focus IN ('individual', 'organisation')),
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS campaign_members (
    campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
    company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
    CHECK ((contact_id IS NULL) <> (company_id IS NULL)),
    UNIQUE (campaign_id, contact_id),
    UNIQUE (campaign_id, company_id)
  );

  CREATE INDEX IF NOT EXISTS campaign_members_contact ON campaign_members (contact_id);
  CREATE INDEX IF NOT EXISTS campaign_members_company ON campaign_members (company_id);
  CREATE INDEX IF NOT EXISTS interactions_contact_created_at ON interactions (contact_id, created_at);
`);

/**
 * Runs work atomically. The write lock is taken up front: busy_timeout cannot rescue a
 * read that is upgraded to a write after another process has committed.
 */
export function transaction<T>(work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function addMissingColumn(table: string, column: string, definition: string) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some(({ name }) => name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

/** The table is only empty before first use, because the last status cannot be deleted. */
function seedStatuses() {
  if (db.prepare('SELECT 1 FROM contact_statuses').get()) return;
  db.exec(`
    INSERT INTO contact_statuses (name, color, position) VALUES ('lead', 'amber', 0), ('active', 'green', 1), ('churned', 'gray', 2);
    INSERT OR IGNORE INTO contact_statuses (name, position) SELECT DISTINCT status, 3 FROM contacts WHERE status <> '';
  `);
}

transaction(() => {
  addMissingColumn('contacts', 'email_verified', 'INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1))');
  addMissingColumn('companies', 'website', 'TEXT');
  addMissingColumn('companies', 'address', 'TEXT');
  seedStatuses();
});
