import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCrmMcpServer } from "./mcp.js";

const server = createCrmMcpServer();
const transport = new StdioServerTransport();
await server.connect(transport);
