import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

process.env.CRM_DB_PATH = ':memory:';
const { db } = await import('../src/db.ts');
const { crmService } = await import('../src/service.ts');

const names = () => crmService.listStatuses().map(({ name }) => name);
const idOf = (name: string) => crmService.listStatuses().find((status) => status.name === name)!.id;

beforeEach(() => {
  db.exec(`
    DELETE FROM contacts; DELETE FROM contact_statuses;
    INSERT INTO contact_statuses (name, position) VALUES ('lead', 0), ('active', 1), ('churned', 2);
  `);
});

after(() => db.close());

test('new statuses can be used, and matching ignores case', () => {
  crmService.createStatus({ name: ' Partner ', color: 'blue' });
  assert.deepEqual(names(), ['lead', 'active', 'churned', 'Partner']);
  assert.equal(crmService.upsertContact({ name: 'Alice', status: 'partner' })?.status, 'Partner');
  assert.equal(crmService.searchContacts('', 'PARTNER').length, 1);
  assert.throws(() => crmService.createStatus({ name: 'LEAD' }), /already exists/);
});

test('unknown statuses are rejected with the valid names', () => {
  assert.throws(() => crmService.upsertContact({ name: 'Alice', status: 'nope' }), /lead, active, churned/);
  assert.throws(() => crmService.searchContacts('', 'nope'), /Unknown status/);
});

test('renaming a status carries its contacts along', () => {
  const alice = crmService.upsertContact({ name: 'Alice', status: 'active' });
  assert.equal(crmService.updateStatus(idOf('active'), { name: 'Customer' })?.name, 'Customer');
  assert.equal(crmService.getContactContext(Number(alice?.id))?.contact.status, 'Customer');
  assert.equal(crmService.updateStatus(idOf('Customer'), { name: 'customer', color: 'red' })?.color, 'red');
  assert.throws(() => crmService.updateStatus(idOf('customer'), { name: 'lead' }), /already exists/);
  assert.equal(crmService.updateStatus(99999, { name: 'Missing' }), null);
});

test('the first status is the default for new contacts', () => {
  crmService.reorderStatuses({ ids: [idOf('churned'), idOf('lead'), idOf('active')] });
  assert.deepEqual(names(), ['churned', 'lead', 'active']);
  assert.equal(crmService.upsertContact({ name: 'Alice' })?.status, 'churned');
  assert.throws(() => crmService.reorderStatuses({ ids: [idOf('lead')] }), /has changed/);
});

test('deleting a status in use needs a replacement', () => {
  const alice = crmService.upsertContact({ name: 'Alice', status: 'lead' });
  assert.throws(() => crmService.deleteStatus(idOf('lead')), /used by 1 contact/);
  assert.throws(() => crmService.deleteStatus(idOf('lead'), idOf('lead')), /another existing status/);
  crmService.deleteStatus(idOf('lead'), idOf('active'));
  assert.equal(crmService.getContactContext(Number(alice?.id))?.contact.status, 'active');
  crmService.deleteStatus(idOf('churned'));
  assert.throws(() => crmService.deleteStatus(idOf('active')), /At least one/);
  assert.deepEqual(names(), ['active']);
});
