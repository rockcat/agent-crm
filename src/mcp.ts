import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { CompanyInput, CompanySectorInput, CompanyUpdateInput } from './companies.ts';
import { crmService, ContactInput, DealInput, InteractionInput } from './service.ts';

const jsonResult = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

const companyResult = (companyId: number, company: unknown) => company
  ? jsonResult(company)
  : { isError: true, content: [{ type: 'text' as const, text: `Company ${companyId} not found` }] };

export function createCrmMcpServer() {
  const server = new McpServer({
    name: 'minimal-agent-crm',
    version: '1.0.0',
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
      description: 'Fetch full profile, active deals, and recent interaction history for a contact ID.',
      inputSchema: z.object({ contact_id: z.number().int() }),
    },
    async ({ contact_id }) => {
      const ctx = crmService.getContactContext(contact_id);
      if (!ctx) return { isError: true, content: [{ type: 'text', text: `Contact ${contact_id} not found` }] };
      return jsonResult(ctx);
    }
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
      description: 'Fetch a company with its details, contacts, and deals.',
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
