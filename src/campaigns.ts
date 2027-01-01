import * as z from 'zod/v4';
import { db, transaction } from './db.ts';
import { ConflictError, validationError } from './errors.ts';

const focus = z.enum(['individual', 'organisation'])
  .describe('individual: members are contacts; organisation: members are companies');

export const CampaignInput = z.object({ name: z.string().trim().min(1).max(200), focus });
export const CampaignUpdateInput = CampaignInput.partial();
export const CampaignMembersInput = z.object({
  member_ids: z.array(z.number().int()).min(1).describe('Contact IDs or company IDs, depending on the focus of the campaign'),
});

type Focus = z.infer<typeof focus>;

interface Campaign {
  id: number;
  name: string;
  focus: Focus;
  created_at: string;
  member_count: number;
}

const MEMBERS = {
  individual: {
    column: 'contact_id', table: 'contacts', noun: 'Contact',
    fields: `m.id, m.name, m.email, m.role, m.status, (SELECT name FROM companies WHERE id = m.company_id) AS company_name`,
  },
  organisation: {
    column: 'company_id', table: 'companies', noun: 'Company',
    fields: 'm.id, m.name, m.website, m.industry AS sector',
  },
} as const;

const CAMPAIGN_FIELDS = `
  ca.id, ca.name, ca.focus, ca.created_at,
  (SELECT COUNT(*) FROM campaign_members cm WHERE cm.campaign_id = ca.id) AS member_count
`;

function findCampaign(campaignId: number) {
  const campaign = db.prepare(`SELECT ${CAMPAIGN_FIELDS} FROM campaigns ca WHERE ca.id = ?`).get(campaignId);
  return (campaign as unknown as Campaign | undefined) ?? null;
}

function assertNameAvailable(name: string, exceptId = 0) {
  if (db.prepare('SELECT 1 FROM campaigns WHERE name = ? AND id <> ?').get(name, exceptId)) {
    throw new ConflictError(`A campaign named "${name}" already exists.`);
  }
}

/** The campaigns that a contact or company belongs to. */
export function campaignsOf(memberFocus: Focus, memberId: number) {
  return db.prepare(`
    SELECT ${CAMPAIGN_FIELDS} FROM campaigns ca JOIN campaign_members own ON own.campaign_id = ca.id
    WHERE own.${MEMBERS[memberFocus].column} = ? ORDER BY ca.name, ca.id
  `).all(memberId);
}

export const campaignService = {
  searchCampaigns(query = '') {
    return db.prepare(`SELECT ${CAMPAIGN_FIELDS} FROM campaigns ca WHERE ca.name LIKE ? ORDER BY ca.created_at DESC, ca.id DESC LIMIT 50`)
      .all(`%${query}%`);
  },

  getCampaignContext(campaignId: number) {
    const campaign = findCampaign(campaignId);
    if (!campaign) return null;
    const { column, table, fields } = MEMBERS[campaign.focus];
    const members = db.prepare(`
      SELECT ${fields} FROM campaign_members cm JOIN ${table} m ON m.id = cm.${column}
      WHERE cm.campaign_id = ? ORDER BY m.name COLLATE NOCASE, m.id
    `).all(campaignId);
    return { campaign, members };
  },

  createCampaign(raw: z.input<typeof CampaignInput>) {
    const data = CampaignInput.parse(raw);
    return transaction(() => {
      assertNameAvailable(data.name);
      const { lastInsertRowid } = db.prepare('INSERT INTO campaigns (name, focus) VALUES (?, ?)').run(data.name, data.focus);
      return findCampaign(Number(lastInsertRowid));
    });
  },

  /** The focus can only change while the campaign is empty, because it decides what the members are. */
  updateCampaign(campaignId: number, raw: z.input<typeof CampaignUpdateInput>) {
    const data = CampaignUpdateInput.parse(raw);
    return transaction(() => {
      const current = findCampaign(campaignId);
      if (!current) return null;
      const next = { name: data.name ?? current.name, focus: data.focus ?? current.focus };
      assertNameAvailable(next.name, campaignId);
      if (next.focus !== current.focus && current.member_count) {
        throw new ConflictError('Remove all members before changing the focus of a campaign.');
      }
      db.prepare('UPDATE campaigns SET name = ?, focus = ? WHERE id = ?').run(next.name, next.focus, campaignId);
      return findCampaign(campaignId);
    });
  },

  deleteCampaign(campaignId: number) {
    return db.prepare('DELETE FROM campaigns WHERE id = ? RETURNING *').get(campaignId) ?? null;
  },

  /** Adds all the members or none; those already in the campaign are left alone. */
  addCampaignMembers(campaignId: number, raw: z.input<typeof CampaignMembersInput>) {
    const { member_ids: memberIds } = CampaignMembersInput.parse(raw);
    return transaction(() => {
      const campaign = findCampaign(campaignId);
      if (!campaign) return null;
      const { column, table, noun } = MEMBERS[campaign.focus];
      const exists = db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`);
      const insert = db.prepare(`INSERT INTO campaign_members (campaign_id, ${column}) VALUES (?, ?) ON CONFLICT DO NOTHING`);
      for (const memberId of memberIds) {
        if (!exists.get(memberId)) throw validationError('member_ids', `${noun} ${memberId} not found.`);
        insert.run(campaignId, memberId);
      }
      return findCampaign(campaignId);
    });
  },

  removeCampaignMembers(campaignId: number, raw: z.input<typeof CampaignMembersInput>) {
    const { member_ids: memberIds } = CampaignMembersInput.parse(raw);
    return transaction(() => {
      const campaign = findCampaign(campaignId);
      if (!campaign) return null;
      const remove = db.prepare(`DELETE FROM campaign_members WHERE campaign_id = ? AND ${MEMBERS[campaign.focus].column} = ?`);
      for (const memberId of memberIds) remove.run(campaignId, memberId);
      return findCampaign(campaignId);
    });
  },
};
