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
