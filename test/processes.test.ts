import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';

// Kept small: SQLite's lock is not fair, so a long unbroken burst from one process on a
// slow disk can hold the other off for longer than busy_timeout.
const WRITES = 25;

function setup(t: TestContext) {
  const directory = mkdtempSync(path.join(tmpdir(), 'crm-processes-'));
  const dbPath = path.join(directory, 'crm.db');
  const children: ChildProcess[] = [];
  t.after(async () => {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
        await once(child, 'exit');
      }
    }
    rmSync(directory, { recursive: true, force: true });
  });
  const start = (script: string) => {
    const child = spawn(process.execPath, [path.resolve('src', script)], {
      env: { ...process.env, CRM_DB_PATH: dbPath, CRM_PORT: '0', CRM_HOST: '127.0.0.1' },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    children.push(child);
    return child;
  };
  return { dbPath, start };
}

async function startWeb(start: (script: string) => ChildProcess) {
  const child = start('server.ts');
  const [line] = await once(createInterface({ input: child.stdout! }), 'line', { signal: AbortSignal.timeout(15000) });
  const url = /http:\/\/127\.0\.0\.1:[1-9]\d*/.exec(line)?.[0];
  assert.ok(url, `no chosen port in: ${line}`);
  return { child, url };
}

async function startMcp(start: (script: string) => ChildProcess) {
  const child = start('stdio.ts');
  const pending = new Map<number, (message: any) => void>();
  createInterface({ input: child.stdout! }).on('line', (line) => {
    const message = JSON.parse(line);
    pending.get(message.id)?.(message);
  });
  const send = (message: object) => child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  let id = 0;
  const call = (method: string, params: object) => new Promise<any>((resolve) => {
    pending.set(++id, resolve);
    send({ id, method, params });
  });
  await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  send({ method: 'notifications/initialized' });
  return { child, call };
}

function assertCheckpointed(dbPath: string) {
  const wal = `${dbPath}-wal`;
  assert.ok(!existsSync(wal) || statSync(wal).size === 0, 'the WAL should be written back');
}

test('web and stdio processes write to one database, and closing stdin leaves it complete', { timeout: 60000 }, async (t) => {
  const { dbPath, start } = setup(t);
  const web = await startWeb(start);
  const mcp = await startMcp(start);

  const post = async (index: number) => {
    const response = await fetch(`${web.url}/api/contacts`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `Web ${index}`, email: `web${index}@example.test`, company_name: 'Acme' }),
    });
    assert.equal(response.status, 201, await response.text());
  };
  const callTool = async (index: number) => {
    const { result, error } = await mcp.call('tools/call', {
      name: 'upsert_contact', arguments: { name: `Agent ${index}`, email: `agent${index}@example.test`, company_name: 'Acme' },
    });
    assert.ok(result && !result.isError, JSON.stringify(error ?? result));
  };
  const repeat = async (write: (index: number) => Promise<void>) => {
    for (let index = 0; index < WRITES; index++) await write(index);
  };
  await Promise.all([repeat(post), repeat(callTool)]);

  // Kill the web server outright, so that only the stdio process can write the WAL back.
  web.child.kill('SIGKILL');
  await once(web.child, 'exit');
  mcp.child.stdin!.end();
  assert.deepEqual(await once(mcp.child, 'exit'), [0, null]);
  assertCheckpointed(dbPath);

  const db = new DatabaseSync(dbPath);
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM contacts').get()?.total, WRITES * 2);
  db.close();
});

test('a writer waits for a lock held by another process', { timeout: 30000 }, async (t) => {
  const { dbPath, start } = setup(t);
  const web = await startWeb(start);
  const db = new DatabaseSync(dbPath);
  db.exec('BEGIN IMMEDIATE');
  const response = fetch(`${web.url}/api/contacts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Alice' }),
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
  db.exec('COMMIT');
  db.close();
  assert.equal((await response).status, 201);
});

// Windows terminates a process on SIGTERM without running its handlers.
test('SIGTERM shuts both processes down cleanly', { skip: process.platform === 'win32', timeout: 30000 }, async (t) => {
  const { dbPath, start } = setup(t);
  for (const launch of [startWeb, startMcp]) {
    const { child } = await launch(start);
    child.kill('SIGTERM');
    assert.deepEqual(await once(child, 'exit'), [0, null]);
    assertCheckpointed(dbPath);
  }
});
