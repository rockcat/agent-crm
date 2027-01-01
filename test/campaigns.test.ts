import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

process.env.CRM_DB_PATH = ':memory:';
const { db } = await import('../src/db.ts');
const { crmService } = await import('../src/service.ts');

const contactId = (name: string) => Number(crmService.upsertContact({ name })?.id);
const companyId = (name: string) => Number(crmService.createCompany({ name })?.id);
const campaignId = (name: string, focus: 'individual' | 'organisation') => crmService.createCampaign({ name, focus })!.id;
const memberNames = (id: number) => crmService.getCampaignContext(id)?.members.map(({ name }) => name);

beforeEach(() => {
  db.exec('DELETE FROM campaigns; DELETE FROM contacts; DELETE FROM companies;');
});

after(() => db.close());

test('campaigns hold contacts or companies, which list their campaigns', () => {
  const alice = contactId('Alice');
  const acme = companyId('Acme');
  const people = campaignId('Newsletter', 'individual');
  const orgs = campaignId('Trade show', 'organisation');
  assert.equal(crmService.addCampaignMembers(people, { member_ids: [alice, alice] })?.member_count, 1);
  crmService.addCampaignMembers(orgs, { member_ids: [acme] });
  assert.deepEqual(memberNames(people), ['Alice']);
  assert.deepEqual(memberNames(orgs), ['Acme']);
  assert.deepEqual(crmService.getContactContext(alice)?.campaigns.map(({ name }) => name), ['Newsletter']);
  assert.deepEqual(crmService.getCompanyContext(acme)?.campaigns.map(({ name }) => name), ['Trade show']);
  assert.deepEqual(crmService.searchCampaigns('news').map(({ name }) => name), ['Newsletter']);
});

test('adding members is all or nothing', () => {
  const id = campaignId('Newsletter', 'individual');
  assert.throws(() => crmService.addCampaignMembers(id, { member_ids: [contactId('Alice'), 99999] }), /Contact 99999 not found/);
  assert.deepEqual(memberNames(id), []);
});

test('the focus is fixed while a campaign has members', () => {
  const alice = contactId('Alice');
  const id = campaignId('Newsletter', 'individual');
  crmService.addCampaignMembers(id, { member_ids: [alice] });
  assert.throws(() => crmService.updateCampaign(id, { focus: 'organisation' }), /Remove all members/);
  assert.equal(crmService.updateCampaign(id, { name: 'News' })?.name, 'News');
  assert.equal(crmService.removeCampaignMembers(id, { member_ids: [alice] })?.member_count, 0);
  assert.equal(crmService.updateCampaign(id, { focus: 'organisation' })?.focus, 'organisation');
});

test('campaign names are unique and missing campaigns are reported', () => {
  const id = campaignId('Newsletter', 'individual');
  assert.throws(() => campaignId('newsletter', 'organisation'), /already exists/);
  assert.equal(crmService.updateCampaign(id, { name: 'NEWSLETTER' })?.name, 'NEWSLETTER');
  assert.equal(crmService.getCampaignContext(99999), null);
  assert.equal(crmService.addCampaignMembers(99999, { member_ids: [1] }), null);
  assert.equal(crmService.deleteCampaign(99999), null);
});

test('deleting a member or a campaign only removes the membership', () => {
  const [alice, bob] = [contactId('Alice'), contactId('Bob')];
  const id = campaignId('Newsletter', 'individual');
  crmService.addCampaignMembers(id, { member_ids: [alice, bob] });
  crmService.deleteContact(alice);
  assert.deepEqual(memberNames(id), ['Bob']);
  crmService.deleteCampaign(id);
  assert.deepEqual(crmService.getContactContext(bob)?.campaigns, []);
});
