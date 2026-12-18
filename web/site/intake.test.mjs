const { Response, setTimeout } = globalThis;
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const sample = {
  name: 'Sam',
  company: 'Sample',
  email: 'sam@example.org',
  units: '1–50',
  message: 'A tour please',
};
test('challenges bursts, checks hostname and action, then throttles even verified callers', async (t) => {
  const post = setup(t, {
    bindings: {
      OPEN: 'yes',
      SITE_KEY: 'test',
      SECRET: 'secret',
      CHALLENGE_AFTER: '1',
      MAX_ATTEMPTS: '6',
    },
    outboundService: async (request) => {
      const { response } = await request.json();
      return Response.json({
        success: response !== 'invalid',
        hostname: response === 'wrong' ? 'elsewhere' : 'example.org',
        action: response === 'other' ? 'login' : 'walkthrough',
      });
    },
  });
  assert.equal((await post()).status, 202);
  const change = { email: 'second@example.org' };
  assert.equal((await post(change)).status, 403);
  assert.equal((await post({ ...change, token: 'invalid' })).status, 403);
  assert.equal((await post({ ...change, token: 'wrong' })).status, 403);
  assert.equal((await post({ ...change, token: 'other' })).status, 403);
  assert.equal((await post({ ...change, token: 'valid' })).status, 202);
  assert.equal((await post({ token: 'valid' })).status, 429);
});
test('limits distinct requests targeting one mailbox across networks', async (t) => {
  const post = setup(t);
  for (let i = 1; i <= 4; i++)
    assert.equal((await post({ message: String(i) }, '192.0.2.' + i)).status, i === 4 ? 429 : 202);
});
test('rejects unsafe or incomplete fields before queueing', async (t) => {
  const post = setup(t);
  for (const fields of [
    { name: ' ' },
    { company: '' },
    { email: 'invalid@' },
    { email: 'sam@-example.org' },
    { units: '151' },
    { message: 42 },
    { message: 'x'.repeat(2001) },
    { message: '<b>hey</b>' },
    { message: 'Routing number: 123456789' },
    { message: 'Tenant name: Sam' },
    { message: 'Tenant: Jane Example, rent $900' },
    { message: 'Bank acct: 12345678' },
    { file: 'lease' },
    { website: 'spam' },
  ]) {
    assert.equal((await post(fields)).status, 400);
  }
  assert.equal((await post({ message: 'x'.repeat(2000) }, '192.0.2.9')).status, 202);
  assert.equal(
    (await post({ message: 'Can we import tenant records or open an account now?' }, '192.0.2.9'))
      .status,
    202,
  );
});
test('never confirms when queue is unavailable or intake closed', async (t) => {
  const unavailable = setup(t, {
    ...fixture,
    bindings: { OPEN: 'yes', SITE_KEY: 'test', SECRET: 'secret', FAIL: 'yes' },
  });
  assert.equal((await unavailable()).status, 503);
  assert.equal((await unavailable()).status, 503);
  assert.equal((await setup(t, { bindings: {} })()).status, 503);
});
const fixture = {
  modules: ['site/fixtures/inbox.mjs', 'site/worker.mjs'].map((path) => ({
    type: 'ESModule',
    path,
  })),
};
function setup(t, options = {}) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      scriptPath: 'site/worker.mjs',
      compatibilityDate: '2026-06-01',
      durableObjects: { Limit: 'Limit' },
      queueProducers: ['INBOX'],
      bindings: { OPEN: 'yes', SITE_KEY: 'test', SECRET: 'secret' },
      ...options,
    }),
  );
  t.after(() => mf.dispose());
  return (changes = {}, ip = '192.0.2.1') =>
    mf.dispatchFetch('https://example.org/api/walkthrough', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
      body: JSON.stringify({ ...sample, ...changes }),
    });
}

test('a later receipt survives expiry of the first mailbox slot', async (t) => {
  const post = setup(t, {
    bindings: {
      OPEN: 'yes',
      SITE_KEY: 'test',
      SECRET: 'secret',
      MAX_PER_EMAIL: '2',
      CHALLENGE_AFTER: '20',
      EMAIL_WINDOW_MS: '2000',
    },
  });
  assert.equal((await post()).status, 202);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const later = { message: 'Later request' };
  const receipt = await (await post(later)).json();
  assert.ok(receipt.reference);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal((await post({ message: 'New request' })).status, 202);
  assert.deepEqual(await (await post(later)).json(), receipt);
});

test('simultaneous copies return one durable receipt across addresses', async (t) => {
  const received = [];
  const post = setup(t, {
    ...fixture,
    // Deliver a duplicate pair together, or flush the single request after one second.
    queueConsumers: { INBOX: { maxBatchSize: 2, maxBatchTimeout: 1 } },
    serviceBindings: {
      SINK: async (request) => {
        received.push(...(await request.json()));
        return new Response();
      },
    },
  });
  const a = await Promise.all([post(), post({}, '192.0.2.2')]);
  assert.deepEqual(
    a.map((r) => r.status),
    [202, 202],
  );
  const { reference } = await a[0].json();
  assert.match(reference, /^[a-f0-9-]{36}$/);
  assert.deepEqual(await a[1].json(), { reference });
  for (let i = 0; i < 250 && !received.length; i++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(received, [{ ...sample, reference }]);
});
