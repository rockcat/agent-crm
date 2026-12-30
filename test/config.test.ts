import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatBaseUrl, readListenConfig } from '../src/config.ts';

test('listen settings default to port 3873 on every interface', () => {
  const expected = { port: 3873, hostname: undefined };
  assert.deepEqual(readListenConfig({}), expected);
  assert.deepEqual(readListenConfig({ CRM_PORT: '', CRM_HOST: '' }), expected);
});

test('listen settings are read from the environment', () => {
  assert.deepEqual(readListenConfig({ CRM_PORT: '4567', CRM_HOST: '127.0.0.1' }), { port: 4567, hostname: '127.0.0.1' });
  assert.equal(readListenConfig({ CRM_PORT: '0' }).port, 0);
});

test('invalid ports are rejected', () => {
  for (const port of ['abc', '-1', '1.5', '65536']) {
    assert.throws(() => readListenConfig({ CRM_PORT: port }), /CRM_PORT/);
  }
});

test('base URLs name the host and bracket IPv6 addresses', () => {
  assert.equal(formatBaseUrl(undefined, 3873), 'http://localhost:3873');
  assert.equal(formatBaseUrl('127.0.0.1', 4567), 'http://127.0.0.1:4567');
  assert.equal(formatBaseUrl('::1', 4567), 'http://[::1]:4567');
});
