import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { config } from '../api/grow/fundraising.js';

async function request(method) {
  const headers = new Map();
  const res = {
    setHeader(key, value) { headers.set(key, value); },
    end(value) { this.body = value; },
  };
  const req = { method, get body() { throw new Error('A closed receiver must not read a payload'); } };
  await handler(req, res);
  assert.equal(headers.get('Cache-Control'), 'private, no-store');
  return res;
}

test('the endpoint is reachable while the counter is disabled', async () => {
  const res = await request('GET');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { acceptingPayments: false, counted: false, result: 'disabled' });
  assert.equal((await request('HEAD')).body, undefined);
});

test('unverified deliveries including retries are always denied before processing', async () => {
  assert.equal(config.api.bodyParser, false);
  for (let i = 0; i < 3; i++) {
    const res = await request('POST');
    assert.equal(res.statusCode, 403);
    assert.equal(JSON.parse(res.body).counted, false);
  }
  assert.equal((await request('PUT')).statusCode, 405);
});
