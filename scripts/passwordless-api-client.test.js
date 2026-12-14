'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const createClient = require('../passwordless-api-client');
const helpers = require('../passwordless-input');

function fixture() {
  const phone = '+13135550100';
  const code = '012345';
  const account = Object.freeze({ id: 'fixture-provider', role: 'provider' });
  const calls = [], outbox = [];
  let issued = false, used = false;
  const api = async (path, options) => {
    assert.equal(options.method, 'POST');
    const body = JSON.parse(options.body);
    calls.push({ path, body });
    if (path === '/auth/passwordless/start') {
      assert.deepEqual(body, { phone });
      outbox.push({ phone, code });
      issued = true;
      return { challenge: 'fixture-challenge' };
    }
    assert.equal(path, '/auth/passwordless/verify');
    if (!issued || used || body.challenge !== 'fixture-challenge' || body.code !== code) {
      throw new Error('Verification rejected');
    }
    used = true;
    return { account };
  };
  return { phone, code, account, calls, outbox, client: createClient(api, helpers) };
}

test('normalizes the recipient and preserves leading zero and existing role through the client contract', async () => {
  const { client, phone, code, account, calls, outbox } = fixture();
  const { challenge } = await client.start('(313) 555-0100');
  assert.deepEqual(outbox, [{ phone, code }]);
  assert.deepEqual(await client.verify(challenge, ' 012345 '), { account });
  assert.deepEqual(calls[1].body, { challenge, code });
});

test('does not call transport for malformed phone, absent challenge, or incomplete code', async () => {
  const { client, calls, outbox } = fixture();
  await assert.rejects(client.start('+44 1234'), /valid US phone/);
  await assert.rejects(client.verify('', '012345'), /six-digit/);
  await assert.rejects(client.verify('fixture-challenge', '12345'), /six-digit/);
  assert.deepEqual(calls, []);
  assert.deepEqual(outbox, []);
});

test('rejects start responses without a challenge', async () => {
  for (const response of [null, {}, { challenge: '' }, { challenge: 123 }]) {
    const client = createClient(async () => response, helpers);
    await assert.rejects(client.start('3135550100'), /unavailable/);
  }
});

test('propagates verification rejection from the simulated server rather than returning a session', async () => {
  const { client } = fixture();
  const { challenge } = await client.start('3135550100');
  await assert.rejects(client.verify(challenge, '999999'), /Verification rejected/);
});

test('propagates a transport outage during verification without treating it as success', async () => {
  const unavailable = new Error('Transport unavailable');
  const client = createClient(async () => { throw unavailable; }, helpers);
  await assert.rejects(client.verify('fixture-challenge', '012345'), error => error === unavailable);
});
