import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCrmMcpServer } from "./mcp.ts";
import { closeDatabaseOnExit } from "./shutdown.ts";

closeDatabaseOnExit();
const server = createCrmMcpServer();
const transport = new StdioServerTransport();
await server.connect(transport);
