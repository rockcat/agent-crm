import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

test('existing database is migrated without losing data and can be reopened', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'crm-migration-'));
  const dbPath = path.join(directory, 'legacy.db');
  try {
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE companies (id INTEGER PRIMARY KEY, name TEXT NOT NULL, domain TEXT UNIQUE, industry TEXT, created_at TEXT);
      CREATE TABLE contacts (id INTEGER PRIMARY KEY, company_id INTEGER REFERENCES companies(id), name TEXT NOT NULL, email TEXT UNIQUE, phone TEXT, role TEXT, status TEXT, created_at TEXT);
      INSERT INTO companies (id, name, industry) VALUES (1, 'Acme', 'Technology');
      INSERT INTO contacts (id, company_id, name, email, status) VALUES (1, 1, 'Alice', 'alice@example.test', 'active');
      INSERT INTO contacts (id, name, status) VALUES (2, 'Bob', 'partner');
    `);
    legacy.close();

    const moduleUrl = pathToFileURL(path.resolve('src', 'db.ts')).href;
    const start = () => {
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', `const { db } = await import(${JSON.stringify(moduleUrl)}); db.close();`], {
        env: { ...process.env, CRM_DB_PATH: dbPath }, encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
    };
    start();
    const migrated = new DatabaseSync(dbPath);
    assert.deepEqual({ ...migrated.prepare('SELECT name, email, status, email_verified FROM contacts').get() }, {
      name: 'Alice', email: 'alice@example.test', status: 'active', email_verified: 0,
    });
    assert.deepEqual({ ...migrated.prepare('SELECT industry, website, address FROM companies').get() }, {
      industry: 'Technology', website: null, address: null,
    });
    const statusNames = (database: DatabaseSync) => database.prepare('SELECT name FROM contact_statuses ORDER BY position').all().map(({ name }) => name);
    assert.deepEqual(statusNames(migrated), ['lead', 'active', 'churned', 'partner']);
    migrated.exec("DELETE FROM contact_statuses WHERE name = 'churned'");
    migrated.exec('UPDATE contacts SET email_verified = 1');
    migrated.close();
    start();
    const reopened = new DatabaseSync(dbPath);
    assert.equal(reopened.prepare('SELECT email_verified FROM contacts').get()?.email_verified, 1);
    assert.deepEqual(statusNames(reopened), ['lead', 'active', 'partner'], 'deleted statuses should not come back');
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
