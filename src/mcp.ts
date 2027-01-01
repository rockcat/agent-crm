import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import packageInfo from '../package.json' with { type: 'json' };
import { CampaignInput, CampaignMembersInput, CampaignUpdateInput } from './campaigns.ts';
import { CompanyInput, CompanySectorInput, CompanyUpdateInput } from './companies.ts';
import { crmService, ContactInput, DealInput, InteractionInput } from './service.ts';

const jsonResult = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

const resultOrNotFound = (noun: string, id: number, data: unknown) => data
  ? jsonResult(data)
  : { isError: true, content: [{ type: 'text' as const, text: `${noun} ${id} not found` }] };
const companyResult = (id: number, data: unknown) => resultOrNotFound('Company', id, data);
const campaignResult = (id: number, data: unknown) => resultOrNotFound('Campaign', id, data);

export function createCrmMcpServer() {
  const server = new McpServer({
    name: 'minimal-agent-crm',
    version: packageInfo.version,
  });

  server.registerTool(
    'search_contacts',
    {
      description: 'Search CRM contacts by name, email, company, or status.',
      inputSchema: z.object({
        query: z.string().optional().describe('Name, email, or company keyword'),
        status: ContactInput.shape.status,
      }),
    },
    async ({ query, status }) => jsonResult(crmService.searchContacts(query, status))
  );

  server.registerTool(
    'list_contact_statuses',
    {
      description: 'List the contact statuses configured by the user. New contacts get the first one by default.',
      inputSchema: z.object({}),
    },
    async () => jsonResult(crmService.listStatuses())
  );

  server.registerTool(
    'get_contact_context',
    {
      description: 'Fetch full profile, campaigns, active deals, and recent interaction history for a contact ID.',
      inputSchema: z.object({ contact_id: z.number().int() }),
    },
    async ({ contact_id }) => resultOrNotFound('Contact', contact_id, crmService.getContactContext(contact_id))
  );

  server.registerTool(
    'upsert_contact',
    {
      description: 'Create a new contact (and company if provided) or update an existing contact by email.',
      inputSchema: ContactInput,
    },
    async (input) => jsonResult(crmService.upsertContact(input))
  );

  server.registerTool(
    'search_companies',
    {
      description: 'Search companies by name, website, address, or sector. Omit the query to list them.',
      inputSchema: z.object({ query: z.string().optional() }),
    },
    async ({ query }) => jsonResult(crmService.searchCompanies(query))
  );

  server.registerTool(
    'get_company_context',
    {
      description: 'Fetch a company with its details, contacts, deals, and campaigns.',
      inputSchema: z.object({ company_id: z.number().int() }),
    },
    async ({ company_id }) => companyResult(company_id, crmService.getCompanyContext(company_id))
  );

  server.registerTool(
    'create_company',
    {
      description: 'Create a company. Fails if one with the same name exists.',
      inputSchema: CompanyInput,
    },
    async (input) => jsonResult(crmService.createCompany(input))
  );

  server.registerTool(
    'update_company',
    {
      description: 'Update company details. Only the fields given change; null clears a field.',
      inputSchema: CompanyUpdateInput.extend({ company_id: z.number().int() }),
    },
    async ({ company_id, ...changes }) => companyResult(company_id, crmService.updateCompany(company_id, changes))
  );

  server.registerTool(
    'update_company_sector',
    {
      description: 'Set or clear a company sector for all contacts linked to that company.',
      inputSchema: CompanySectorInput.extend({ company_id: z.number().int() }),
    },
    async ({ company_id, sector }) => companyResult(company_id, crmService.updateCompanySector(company_id, { sector }))
  );

  server.registerTool(
    'search_campaigns',
    {
      description: 'Search marketing campaigns by name. Omit the query to list them.',
      inputSchema: z.object({ query: z.string().optional() }),
    },
    async ({ query }) => jsonResult(crmService.searchCampaigns(query))
  );

  server.registerTool(
    'get_campaign_context',
    {
      description: 'Fetch a marketing campaign with its members.',
      inputSchema: z.object({ campaign_id: z.number().int() }),
    },
    async ({ campaign_id }) => campaignResult(campaign_id, crmService.getCampaignContext(campaign_id))
  );

  server.registerTool(
    'create_campaign',
    {
      description: 'Create a marketing campaign that targets either individuals or organisations.',
      inputSchema: CampaignInput,
    },
    async (input) => jsonResult(crmService.createCampaign(input))
  );

  server.registerTool(
    'update_campaign',
    {
      description: 'Rename a campaign, or change its focus while it has no members.',
      inputSchema: CampaignUpdateInput.extend({ campaign_id: z.number().int() }),
    },
    async ({ campaign_id, ...changes }) => campaignResult(campaign_id, crmService.updateCampaign(campaign_id, changes))
  );

  server.registerTool(
    'add_campaign_members',
    {
      description: 'Add contacts or companies to a campaign, depending on its focus.',
      inputSchema: CampaignMembersInput.extend({ campaign_id: z.number().int() }),
    },
    async ({ campaign_id, member_ids }) => campaignResult(campaign_id, crmService.addCampaignMembers(campaign_id, { member_ids }))
  );

  server.registerTool(
    'remove_campaign_members',
    {
      description: 'Remove contacts or companies from a campaign. They are not deleted.',
      inputSchema: CampaignMembersInput.extend({ campaign_id: z.number().int() }),
    },
    async ({ campaign_id, member_ids }) => campaignResult(campaign_id, crmService.removeCampaignMembers(campaign_id, { member_ids }))
  );

  server.registerTool(
    'create_deal',
    {
      description: 'Create a new sales deal linked to an existing contact.',
      inputSchema: DealInput,
    },
    async (input) => jsonResult(crmService.createDeal(input))
  );

  server.registerTool(
    'update_deal_stage',
    {
      description: 'Move a deal to a new pipeline stage (new, qualified, proposal, won, lost).',
      inputSchema: z.object({
        deal_id: z.number().int(),
        stage: DealInput.shape.stage,
      }),
    },
    async ({ deal_id, stage }) => jsonResult(crmService.updateDealStage(deal_id, stage))
  );

  server.registerTool(
    'log_interaction',
    {
      description: 'Log an email, call, note, or follow-up task for a contact, tagged with your agent_id.',
      inputSchema: InteractionInput,
    },
    async (input) => jsonResult(crmService.logInteraction(input))
  );

  server.registerTool(
    'list_open_tasks',
    {
      description: 'List pending follow-up tasks and next steps across all contacts.',
      inputSchema: z.object({}),
    },
    async () => jsonResult(crmService.getOpenTasks())
  );

  return server;
}
