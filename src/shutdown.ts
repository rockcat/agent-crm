import type { ServerType } from '@hono/node-server';
import { db } from './db.ts';

const CONNECTION_GRACE_MS = 2000;

/** Closes the database on every normal exit, which writes the WAL back into the database file. */
export function closeDatabaseOnExit(server?: ServerType) {
  process.on('exit', () => db.close());

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    if (!server) process.exit(0);
    server.close(() => process.exit(0));
    // Long-lived connections, such as MCP streams, would otherwise block the exit.
    setTimeout(() => process.exit(0), CONNECTION_GRACE_MS);
  };
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, stop);
}
