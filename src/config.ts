export interface ListenConfig {
  port: number;
  /** Undefined listens on every interface, IPv4 and IPv6. */
  hostname: string | undefined;
}

export function readListenConfig(env: Record<string, string | undefined>): ListenConfig {
  const port = Number(env.CRM_PORT || 3873);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`CRM_PORT must be a whole number from 0 to 65535, got "${env.CRM_PORT}".`);
  }
  return { port, hostname: env.CRM_HOST || undefined };
}

export function formatBaseUrl(hostname: string | undefined, port: number): string {
  const host = hostname ?? 'localhost';
  return `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
}
