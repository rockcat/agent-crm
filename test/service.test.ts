import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

process.env.CRM_DB_PATH = ':memory:';
const { db } = await import('../src/db.ts');
const { ContactInput, crmService } = await import('../src/service.ts');

beforeEach(() => {
  db.exec('DELETE FROM contacts; DELETE FROM companies;');
});

after(() => db.close());

test('contact updates preserve omitted status while new contacts default to lead', () => {
  const active = crmService.upsertContact({ name: 'Alice', email: 'alice@example.test', status: 'active' });
  const input = ContactInput.parse({ name: 'Alice', email: 'alice@example.test', phone: '123' });
  const updated = crmService.upsertContact(input);

  assert.equal(updated?.id, active?.id);
  assert.equal(updated?.status, 'active');
  assert.equal(updated?.phone, '123');
  assert.equal(crmService.upsertContact({ name: 'Alice', email: 'alice@example.test', status: 'churned' })?.status, 'churned');
  assert.equal(crmService.upsertContact({ name: 'Bob', email: 'bob@example.test' })?.status, 'lead');
});

test('saving contacts reuses the company with the same name', () => {
  const alice = crmService.upsertContact({ name: 'Alice', email: 'alice@example.test', company_name: 'Acme' });
  const updated = crmService.upsertContact({ name: 'Alice', email: 'alice@example.test', company_name: 'Acme' });
  const bob = crmService.upsertContact({ name: 'Bob', email: 'bob@example.test', company_name: 'Acme' });

  assert.equal(updated?.company_id, alice?.company_id);
  assert.equal(bob?.company_id, alice?.company_id);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM companies WHERE name = ?').get('Acme')?.count, 1);
});

test('existing duplicate company names do not prevent saving contacts', () => {
  db.prepare('INSERT INTO companies (name) VALUES (?), (?)').run('Acme', 'Acme');
  const first = db.prepare('SELECT id FROM companies WHERE name = ? ORDER BY id LIMIT 1').get('Acme');
  const contact = crmService.upsertContact({ name: 'Alice', email: 'alice@example.test', company_name: 'Acme' });

  assert.equal(contact?.company_id, first?.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM companies WHERE name = ?').get('Acme')?.count, 2);
});

test('editing by id supports contacts without email and clearing optional fields', () => {
  const contact = crmService.upsertContact({ name: 'Alice', phone: '123', company_name: 'Acme' });
  const updated = crmService.updateContact(Number(contact?.id), {
    name: 'Alice Smith', email: 'alice@example.test', phone: null,
    role: 'Director', company_name: null, status: 'active',
  });
  assert.equal(updated?.id, contact?.id);
  assert.equal(updated?.name, 'Alice Smith');
  assert.equal(updated?.email, 'alice@example.test');
  assert.equal(updated?.phone, null);
  assert.equal(updated?.company_id, null);
  assert.equal(updated?.status, 'active');
  assert.equal(crmService.updateContact(99999, {
    name: 'Missing', email: null, phone: null, role: null, company_name: 'Unused', status: 'lead',
  }), null);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM companies WHERE name = ?').get('Unused')?.count, 0);
});

test('failed contact edits roll back newly created companies', () => {
  crmService.upsertContact({ name: 'Alice', email: 'alice@example.test' });
  const bob = crmService.upsertContact({ name: 'Bob', email: 'bob@example.test' });
  assert.throws(() => crmService.updateContact(Number(bob?.id), {
    name: 'Bob', email: 'alice@example.test', phone: null, role: null, company_name: 'New company', status: 'lead',
  }), /UNIQUE constraint failed/);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM companies WHERE name = ?').get('New company')?.count, 0);
  assert.equal(db.prepare('SELECT email FROM contacts WHERE id = ?').get(bob?.id ?? 0)?.email, 'bob@example.test');
});

test('deleting a contact removes their deals and activity but not their company', () => {
  const alice = crmService.upsertContact({ name: 'Alice', company_name: 'Acme' });
  const id = Number(alice?.id);
  crmService.createDeal({ contact_id: id, title: 'Big deal' });
  crmService.logInteraction({ contact_id: id, type: 'note', summary: 'Hello' });
  assert.equal(crmService.deleteContact(id)?.name, 'Alice');
  assert.equal(crmService.getContactContext(id), null);
  for (const table of ['deals', 'interactions']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE contact_id = ?`).get(id)?.count, 0);
  }
  assert.equal(crmService.getCompanyContext(Number(alice?.company_id))?.company.name, 'Acme');
  assert.equal(crmService.deleteContact(id), null);
});

test('open deals exclude won and lost deals', () => {
  const contact = crmService.upsertContact({ name: 'Alice', email: 'alice@example.test' });
  for (const stage of ['new', 'qualified', 'proposal', 'won', 'lost'] as const) {
    crmService.createDeal({ contact_id: Number(contact?.id), title: stage, stage });
  }
  assert.deepEqual(crmService.listOpenDeals().map((deal) => deal.stage).sort(), ['new', 'proposal', 'qualified']);
});

test('verification defaults to false, is preserved on upsert and resets on email change', () => {
  const alice = crmService.upsertContact({ name: 'Alice', email: 'alice@example.test' });
  assert.equal(alice?.email_verified, 0);
  assert.equal(crmService.upsertContact({ name: 'Alice', email: 'alice@example.test', email_verified: true })?.email_verified, 1);
  assert.equal(crmService.upsertContact({ name: 'Alice', email: 'alice@example.test' })?.email_verified, 1);
  const edit = { name: 'Alice', email: 'alice@example.test', phone: null, role: null, company_name: null, status: 'lead' as const };
  assert.equal(crmService.updateContact(Number(alice?.id), edit)?.email_verified, 1);
  assert.equal(crmService.updateContact(Number(alice?.id), { ...edit, email: 'new@example.test', email_verified: true })?.email_verified, 0);
  assert.equal(crmService.updateContact(Number(alice?.id), { ...edit, email: 'new@example.test', email_verified: true })?.email_verified, 1);
  assert.equal(crmService.updateContact(Number(alice?.id), { ...edit, email: null })?.email_verified, 0);
  assert.throws(() => crmService.upsertContact({ name: 'No email', email_verified: true }), /email address is required/);
  assert.throws(() => crmService.updateContact(Number(alice?.id), { ...edit, email: null, email_verified: true }), /email address is required/);
});

test('company sector is shared and can be cleared', () => {
  const alice = crmService.upsertContact({ name: 'Alice', company_name: 'Acme' });
  const bob = crmService.upsertContact({ name: 'Bob', company_name: 'Acme' });
  const companyId = Number(alice?.company_id);
  assert.equal(crmService.updateCompanySector(companyId, { sector: 'Technology' })?.sector, 'Technology');
  assert.equal(crmService.getContactContext(Number(bob?.id))?.contact.company_sector, 'Technology');
  assert.equal(crmService.updateCompanySector(companyId, { sector: null })?.sector, null);
  assert.equal(crmService.getContactContext(Number(alice?.id))?.contact.company_sector, null);
  assert.equal(crmService.updateCompanySector(99999, { sector: 'Other' }), null);
});

test('surname sorting and status filtering apply before the 50-contact limit', () => {
  for (let i = 0; i < 55; i++) {
    crmService.upsertContact({ name: `Person Zebra${String(i).padStart(2, '0')}`, status: 'lead' });
  }
  crmService.upsertContact({ name: '  Zoey   Adams  ', status: 'active' });
  crmService.upsertContact({ name: 'Alice Adams', status: 'active' });
  crmService.upsertContact({ name: 'Madonna', status: 'churned' });

  const sorted = crmService.searchContacts('', undefined, 'surname');
  assert.equal(sorted.length, 50);
  assert.deepEqual(sorted.slice(0, 3).map((contact) => contact.name), ['  Zoey   Adams  ', 'Alice Adams', 'Madonna']);
  assert.deepEqual(crmService.searchContacts('', 'active', 'surname_desc').map((contact) => contact.name), ['  Zoey   Adams  ', 'Alice Adams']);
  assert.deepEqual(crmService.searchContacts('Zoey', 'active', 'surname').map((contact) => contact.name), ['  Zoey   Adams  ']);
  assert.equal(crmService.searchContacts('Zoey', 'lead', 'surname').length, 0);
});

test('activity sorting uses latest interaction and puts contacts without activity last', () => {
  const alice = crmService.upsertContact({ name: 'Alice' });
  const bob = crmService.upsertContact({ name: 'Bob' });
  crmService.upsertContact({ name: 'Carol' });
  const insert = db.prepare(`INSERT INTO interactions (contact_id, type, summary, created_at) VALUES (?, 'note', 'test', ?)`);
  insert.run(alice?.id ?? 0, '2026-01-01 10:00:00');
  insert.run(alice?.id ?? 0, '2026-01-03 10:00:00');
  insert.run(bob?.id ?? 0, '2026-01-02 10:00:00');

  const newest = crmService.searchContacts('', undefined, 'activity');
  assert.deepEqual(newest.map((contact) => contact.name), ['Alice', 'Bob', 'Carol']);
  assert.equal(newest[0].last_activity, '2026-01-03 10:00:00');
  assert.equal(newest[2].last_activity, null);
  assert.deepEqual(crmService.searchContacts('', undefined, 'activity_oldest').map((contact) => contact.name), ['Bob', 'Alice', 'Carol']);
});

test('activity sort finds recently active contacts beyond the default 50 results', () => {
  for (let i = 0; i < 55; i++) crmService.upsertContact({ name: `Contact ${i}` });
  const recent = crmService.upsertContact({ name: 'Recently active' });
  crmService.logInteraction({ contact_id: Number(recent?.id), type: 'call', summary: 'Follow up' });
  const results = crmService.searchContacts('', undefined, 'activity');
  assert.equal(results.length, 50);
  assert.deepEqual({ ...crmService.getCounts() }, { contacts: 56, companies: 0, campaigns: 0 });
  assert.equal(results[0].name, 'Recently active');
});
