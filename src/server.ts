import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { fileURLToPath } from "node:url";
import { ZodError } from "zod";
import { ConflictError } from "./errors.ts";
import { crmService, ContactSort } from "./service.ts";
import { createCrmMcpServer } from "./mcp.ts";
import { formatBaseUrl, readListenConfig } from "./config.ts";
import { closeDatabaseOnExit } from "./shutdown.ts";

const app = new Hono();

app.onError((error, c) => {
  if (error instanceof ZodError) {
    return c.json({ error: error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ") }, 400);
  }
  if (error instanceof ConflictError) return c.json({ error: error.message }, 409);
  if (error.message.includes("UNIQUE constraint failed: contacts.email")) {
    return c.json({ error: "A contact with that email already exists." }, 409);
  }
  console.error(error);
  return c.json({ error: "An unexpected error occurred." }, 500);
});

const publicRoot = fileURLToPath(new URL("../public/", import.meta.url));
app.get("/", serveStatic({ root: publicRoot, path: "index.html" }));
app.get("/:file{[a-z-]+\\.(?:js|css)}", serveStatic({ root: publicRoot }));

// --- REST API ---
app.get("/api/contacts", (c) => {
  const q = c.req.query("q") ?? "";
  const status = c.req.query("status");
  const sort = c.req.query("sort");
  return c.json(crmService.searchContacts(q, status, sort === undefined ? undefined : ContactSort.parse(sort)));
});

app.get("/api/contacts/:id", (c) => {
  const ctx = crmService.getContactContext(Number(c.req.param("id")));
  return ctx ? c.json(ctx) : c.json({ error: "Not found" }, 404);
});

app.post("/api/contacts", async (c) => {
  const body = await c.req.json();
  return c.json(crmService.upsertContact(body), 201);
});

app.put("/api/contacts/:id", async (c) => {
  const contact = crmService.updateContact(Number(c.req.param("id")), await c.req.json());
  return contact ? c.json(contact) : c.json({ error: "Not found" }, 404);
});

app.delete("/api/contacts/:id", (c) => {
  const contact = crmService.deleteContact(Number(c.req.param("id")));
  return contact ? c.json(contact) : c.json({ error: "Not found" }, 404);
});

app.get("/api/companies", (c) => c.json(crmService.searchCompanies(c.req.query("q"))));

app.get("/api/companies/:id", (c) => {
  const context = crmService.getCompanyContext(Number(c.req.param("id")));
  return context ? c.json(context) : c.json({ error: "Not found" }, 404);
});

app.post("/api/companies", async (c) => c.json(crmService.createCompany(await c.req.json()), 201));

app.patch("/api/companies/:id", async (c) => {
  const company = crmService.updateCompany(Number(c.req.param("id")), await c.req.json());
  return company ? c.json(company) : c.json({ error: "Not found" }, 404);
});

app.delete("/api/companies/:id", (c) => {
  const company = crmService.deleteCompany(Number(c.req.param("id")));
  return company ? c.json(company) : c.json({ error: "Not found" }, 404);
});

app.patch("/api/companies/:id/sector", async (c) => {
  const company = crmService.updateCompanySector(Number(c.req.param("id")), await c.req.json());
  return company ? c.json(company) : c.json({ error: "Not found" }, 404);
});

app.get("/api/campaigns", (c) => c.json(crmService.searchCampaigns(c.req.query("q"))));

app.post("/api/campaigns", async (c) => c.json(crmService.createCampaign(await c.req.json()), 201));

app.get("/api/campaigns/:id", (c) => {
  const context = crmService.getCampaignContext(Number(c.req.param("id")));
  return context ? c.json(context) : c.json({ error: "Not found" }, 404);
});

app.patch("/api/campaigns/:id", async (c) => {
  const campaign = crmService.updateCampaign(Number(c.req.param("id")), await c.req.json());
  return campaign ? c.json(campaign) : c.json({ error: "Not found" }, 404);
});

app.delete("/api/campaigns/:id", (c) => {
  const campaign = crmService.deleteCampaign(Number(c.req.param("id")));
  return campaign ? c.json(campaign) : c.json({ error: "Not found" }, 404);
});

app.post("/api/campaigns/:id/members", async (c) => {
  const campaign = crmService.addCampaignMembers(Number(c.req.param("id")), await c.req.json());
  return campaign ? c.json(campaign) : c.json({ error: "Not found" }, 404);
});

app.delete("/api/campaigns/:id/members/:memberId", (c) => {
  const campaign = crmService.removeCampaignMembers(Number(c.req.param("id")), { member_ids: [Number(c.req.param("memberId"))] });
  return campaign ? c.json(campaign) : c.json({ error: "Not found" }, 404);
});

app.get("/api/counts", (c) => c.json(crmService.getCounts()));

app.get("/api/statuses", (c) => c.json(crmService.listStatuses()));

app.post("/api/statuses", async (c) => c.json(crmService.createStatus(await c.req.json()), 201));

app.put("/api/statuses/order", async (c) => c.json(crmService.reorderStatuses(await c.req.json())));

app.patch("/api/statuses/:id", async (c) => {
  const status = crmService.updateStatus(Number(c.req.param("id")), await c.req.json());
  return status ? c.json(status) : c.json({ error: "Not found" }, 404);
});

app.delete("/api/statuses/:id", (c) => {
  const replacement = c.req.query("replacement_id");
  const statuses = crmService.deleteStatus(Number(c.req.param("id")), replacement === undefined ? undefined : Number(replacement));
  return statuses ? c.json(statuses) : c.json({ error: "Not found" }, 404);
});

app.get("/api/deals", (c) => c.json(crmService.listOpenDeals()));

app.post("/api/deals", async (c) => {
  const body = await c.req.json();
  return c.json(crmService.createDeal(body), 201);
});

app.patch("/api/deals/:id/stage", async (c) => {
  const { stage } = await c.req.json();
  return c.json(crmService.updateDealStage(Number(c.req.param("id")), stage));
});

app.post("/api/interactions", async (c) => {
  const body = await c.req.json();
  return c.json(crmService.logInteraction(body), 201);
});


import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

app.all("/mcp", async (c) => {
  const mcpServer = createCrmMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  await mcpServer.connect(transport);
  return transport.handleRequest(c.req.raw);
})

const { port, hostname } = readListenConfig(process.env);
const server = serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`CRM running on ${formatBaseUrl(hostname, info.port)} (REST: /api/*, MCP: /mcp)`);
});
closeDatabaseOnExit(server);
