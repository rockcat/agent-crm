import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

process.env.CRM_DB_PATH = ':memory:';
const { db } = await import('../src/db.ts');
const { crmService } = await import('../src/service.ts');

beforeEach(() => {
  db.exec('DELETE FROM contacts; DELETE FROM companies;');
});

after(() => db.close());

test('companies are created with details and found by any of them', () => {
  const company = crmService.createCompany({ name: ' Acme ', website: 'acme.test', address: '1 High St\nLeeds', sector: 'Tools' });
  assert.equal(company?.name, 'Acme');
  assert.equal(company?.website, 'https://acme.test');
  assert.equal(company?.address, '1 High St\nLeeds');
  crmService.createCompany({ name: 'Other' });
  for (const query of ['acm', 'acme.test', 'leeds', 'tools']) {
    assert.deepEqual(crmService.searchCompanies(query).map(({ name }) => name), ['Acme']);
  }
  assert.equal(crmService.searchCompanies().length, 2);
});

test('company updates change only the given fields and null clears them', () => {
  const id = Number(crmService.createCompany({ name: 'Acme', website: 'http://acme.test', address: 'Leeds' })?.id);
  const renamed = crmService.updateCompany(id, { name: 'Acme Ltd' });
  assert.equal(renamed?.website, 'http://acme.test');
  assert.equal(renamed?.address, 'Leeds');
  assert.equal(crmService.updateCompany(id, { address: null })?.address, null);
  assert.equal(crmService.updateCompany(id, {})?.name, 'Acme Ltd');
  assert.equal(crmService.updateCompany(99999, { name: 'Missing' }), null);
});

test('unsafe or malformed websites are rejected', () => {
  for (const website of ['javascript:alert(1)', 'javascript://acme.test/%0aalert(1)', 'ftp://acme.test', 'not a website', 'acme']) {
    assert.throws(() => crmService.createCompany({ name: 'Acme', website }), /Enter a website/, website);
  }
});

test('company names cannot be duplicated by creating or renaming', () => {
  crmService.createCompany({ name: 'Acme' });
  const other = crmService.createCompany({ name: 'Other' });
  assert.throws(() => crmService.createCompany({ name: 'Acme' }), /already exists/);
  assert.throws(() => crmService.updateCompany(Number(other?.id), { name: 'Acme' }), /already exists/);
});

test('only companies without contacts can be deleted, and moved contacts keep their deals', () => {
  const id = Number(crmService.createCompany({ name: 'Acme' })?.id);
  const alice = crmService.upsertContact({ name: 'Alice', email: 'alice@example.test', company_name: 'Acme' });
  crmService.createDeal({ contact_id: Number(alice?.id), title: 'Big deal' });
  assert.throws(() => crmService.deleteCompany(id), /still has contacts/);
  const moved = crmService.upsertContact({ name: 'Alice', email: 'alice@example.test', company_name: 'Other' });
  assert.equal(crmService.deleteCompany(id)?.name, 'Acme');
  assert.equal(crmService.getCompanyContext(id), null);
  assert.equal(crmService.getContactContext(Number(alice?.id))?.deals[0].company_id, moved?.company_id);
  assert.equal(crmService.deleteCompany(id), null);
});

test('a company lists its contacts and deals, and contacts show its details', () => {
  const company = crmService.createCompany({ name: 'Acme', website: 'acme.test', address: 'Leeds' });
  const alice = crmService.upsertContact({ name: 'Alice', company_name: 'Acme' });
  crmService.createDeal({ contact_id: Number(alice?.id), title: 'Big deal' });
  const context = crmService.getCompanyContext(Number(company?.id));
  assert.equal(context?.company.contact_count, 1);
  assert.deepEqual(context?.contacts.map(({ name }) => name), ['Alice']);
  assert.deepEqual(context?.deals.map(({ title, contact_name }) => [title, contact_name]), [['Big deal', 'Alice']]);
  const contact = crmService.getContactContext(Number(alice?.id))?.contact;
  assert.equal(contact?.company_website, 'https://acme.test');
  assert.equal(contact?.company_address, 'Leeds');
  assert.equal(crmService.getCompanyContext(99999), null);
});
