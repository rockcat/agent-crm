import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { crmService } from "./service.ts";
import { createCrmMcpServer } from "./mcp.ts";

const app = new Hono();

// --- REST API ---
app.get("/api/contacts", (c) => {
  const q = c.req.query("q") ?? "";
  return c.json(crmService.searchContacts(q));
});

app.get("/api/contacts/:id", (c) => {
  const ctx = crmService.getContactContext(Number(c.req.param("id")));
  return ctx ? c.json(ctx) : c.json({ error: "Not found" }, 404);
});

app.post("/api/contacts", async (c) => {
  const body = await c.req.json();
  return c.json(crmService.upsertContact(body), 201);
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

serve({ fetch: app.fetch, port: 3873 }, () => {
  console.log("CRM running on http://localhost:3873 (REST: /api/*, MCP: /mcp)");
});
