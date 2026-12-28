const { Response, setTimeout } = globalThis;
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Delivery } from './delivery.mjs';
import worker from './worker.mjs';
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const sample = {
  name: 'Sam',
  company: 'Sample',
  email: 'sam@example.org',
  units: '1–50',
  message: 'A tour please',
};
const { Request, structuredClone } = globalThis;
test('website redirects only clean staff bookmarks and canonical www visits', async () => {
  const visit = (path, method = 'GET') =>
    worker.fetch(new Request('https://' + path, { method }), {
      ASSETS: { fetch: () => new Response('public preview') },
    });
  for (const method of ['GET', 'HEAD']) {
    for (const [source, target] of [
      ['www.leasebook.io/', 'https://leasebook.io/#'],
      ['www.leasebook.io/dashboard', 'https://leasebook.io/dashboard#'],
      ...['dashboard', 'properties', 'owners', 'tenants', 'reports', 'operations', 'banking'].map(
        (path) => ['leasebook.io/' + path, 'https://demo.leasebook.io/login#'],
      ),
    ]) {
      const result = await visit(source, method);
      assert.equal(result.status, 302, source);
      assert.equal(result.headers.get('location'), target);
      assert.equal(result.headers.get('cache-control'), 'no-store');
      assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
    }
  }
  assert.equal(await (await visit('leasebook.io/')).text(), 'public preview');
  for (const host of ['www.leasebook.io', 'leasebook.io']) {
    for (const path of [
      '/login',
      '/portal/enroll?token=test',
      '/account/security',
      '/reset',
      '/owners/42',
      '/dashboard?code=test',
      '/?token=test',
      '/dashboard/',
      '/%64ashboard',
      '//dashboard',
      '/signup',
    ]) {
      const result = await visit(host + path);
      assert.equal(result.status, 404, host + path);
      assert.equal(result.headers.has('location'), false);
    }
    assert.equal((await visit(host + '/dashboard', 'POST')).status, 404);
    assert.equal((await visit(host + '/api/signup', 'POST')).status, 404);
  }
  assert.equal((await visit('www.leasebook.io/api/walkthrough', 'POST')).status, 404);
  assert.equal((await visit('demo.leasebook.io/dashboard')).status, 404);
});
const reference = 'e95df275-cf03-4c15-a4a2-e0f4141a513c';
const start = Date.parse('2026-12-18T15:00:00Z');
const hour = 3600000;
const day = 24 * hour;
function rehearsal(t, respond, alertStatus = 200, sender = 'tour@example.org') {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const rows = new Map(),
    tags = {},
    sends = [],
    alerts = [];
  let alarm;
  const storage = {
    get: async (key) => structuredClone(rows.get(key)),
    put: async (key, value) => rows.set(key, structuredClone(value)),
    setAlarm: async (time) => {
      alarm = time;
    },
    deleteAll: async () => rows.clear(),
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://alerts.example.org/') {
      alerts.push(JSON.parse(options.body));
      return new Response(null, { status: alertStatus });
    }
    sends.push(options.headers['Idempotency-Key']);
    tags[sends.at(-1).split('/')[0]] = Object.fromEntries(
      JSON.parse(options.body).tags.map(({ name, value }) => [name, value]),
    );
    return respond?.(sends.length) ?? Response.json({ id: 'sent-' + sends.length });
  });
  const object = new Delivery(
    { storage, blockConcurrencyWhile: (fn) => fn() },
    {
      ALERT_URL: 'https://alerts.example.org/',
      WEBSITE_FROM: sender,
      WEBSITE_KEY: 'test',
    },
  );
  const accept = () =>
    object.fetch(
      new Request('https://internal/accept', {
        method: 'POST',
        body: JSON.stringify({ request: { ...sample, reference }, received: start }),
      }),
    );
  return {
    accept,
    tags,
    sends,
    alerts,
    rows,
    object,
    next: () => alarm,
    async run(time = alarm) {
      t.mock.timers.setTime(time);
      alarm = undefined;
      await object.alarm();
    },
  };
}
async function event(r, kind, type, id, signature = true) {
  const body = JSON.stringify({
    type: 'email.' + type,
    data: { email_id: id, tags: r.tags[kind] },
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const mac = createHmac('sha256', 'test-signing-key')
    .update('msg.' + timestamp + '.' + body + (signature ? '' : ' '))
    .digest('base64');
  return worker.fetch(
    new Request('https://leasebook.io/api/mail-events', {
      method: 'POST',
      headers: {
        'svix-id': 'msg',
        'svix-timestamp': String(timestamp),
        'svix-signature': 'v1,' + mac,
      },
      body,
    }),
    {
      WEBHOOK_SECRET: 'whsec_dGVzdC1zaWduaW5nLWtleQ==',
      Delivery: {
        idFromName: (x) => x,
        get: (x) =>
          x === reference
            ? { fetch: (url, options) => r.object.fetch(new Request(url, options)) }
            : null,
      },
    },
  );
}
test('backlogged requests still get a first attempt before expiry', async (t) => {
  const r = rehearsal(t);
  await r.accept();
  await r.run(start + day);
  assert.deepEqual(r.sends, ['inquiry/' + reference, 'ack/' + reference]);
  assert.deepEqual(r.tags, {
    inquiry: { reference, kind: 'inquiry' },
    ack: { reference, kind: 'ack' },
  });
});
test('mailbox cannot act as the website sender at intake or on queued work', async (t) => {
  const sender = 'Hello@Leasebook.io';
  const post = setup(t, {
    bindings: { OPEN: 'yes', SITE_KEY: 'test', SECRET: 'secret', WEBSITE_FROM: sender },
  });
  assert.equal((await post()).status, 503);
  const r = rehearsal(t, null, 200, sender);
  await r.accept();
  await r.run();
  assert.equal(r.sends.length, 0);
  assert.equal(r.alerts.length, 2);
});
test('refuses intake with no separate delivery alert channel', async (t) => {
  const post = setup(t, {
    bindings: { OPEN: 'yes', SITE_KEY: 'test', SECRET: 'secret', ALERT_URL: '' },
  });
  assert.equal((await post()).status, 503);
});
test('dates unconverted mailbox review twelve calendar months from last meaningful contact', () => {
  const review = (date) =>
    execFileSync(globalThis.process.execPath, ['site/mailbox-review.mjs', date], {
      encoding: 'utf8',
    }).trim();
  assert.equal(review('2026-12-19'), '2027-12-19');
  assert.equal(review('2028-02-29'), '2029-02-28');
});
test('recovers a bounced inquiry privately with a Monday reply deadline and discards spam without replay', async (t) => {
  const r = rehearsal(t);
  await r.accept();
  await r.run();
  await event(r, 'inquiry', 'bounced', 'sent-1');
  await r.run();
  assert.deepEqual(r.alerts, [{ reference, kind: 'inquiry', reason: 'bounced' }]);
  const url = 'https://internal/recover';
  const recovery = await r.object.fetch(new Request(url));
  assert.deepEqual(await recovery.json(), {
    request: { ...sample, reference },
    replyBy: '2026-12-21T15:00:00.000Z',
  });
  assert.equal(
    (await worker.fetch(new Request('https://leasebook.io/recover', { method: 'DELETE' }), {}))
      .status,
    404,
  );
  await r.object.fetch(new Request(url, { method: 'DELETE' }));
  await r.accept();
  assert.equal((await r.object.fetch(new Request(url))).status, 404);
  assert.ok(!JSON.stringify([...r.rows.values()]).includes(sample.email));
  await r.run();
  assert.equal(r.sends.length, 2);
});
test('stops ambiguous retries before keys expire and an alert outage cannot postpone erasure', async (t) => {
  const r = rehearsal(t, () => new Response(null, { status: 503 }), 503);
  await r.accept();
  const firstAttempt = start + day;
  await r.run(firstAttempt);
  assert.equal(r.sends.length, 2);
  await r.run(firstAttempt + 60000);
  assert.equal(r.sends.length, 4);
  await r.run(firstAttempt + 23 * hour);
  assert.equal(r.sends.length, 4);
  assert.deepEqual(
    r.alerts.filter((a) => a.reason === 'unconfirmed').map((a) => a.kind),
    ['inquiry', 'ack'],
  );
  assert.ok(r.next() <= Date.now() + 5 * 60000);
  await r.run(start + 7 * day - 100);
  assert.equal(r.next(), start + 7 * day);
  await r.run();
  assert.ok(!JSON.stringify([...r.rows.values()]).includes(sample.message));
  await r.run(start + 30 * day);
  assert.equal(r.rows.size, 0);
});
test('escalates before expiry, removes undelivered content at seven days and clears diagnostics at thirty', async (t) => {
  const r = rehearsal(t);
  await r.accept();
  await r.run();
  await event(r, 'ack', 'delivered', 'sent-2');
  await r.run();
  assert.ok(r.next() <= start + hour);
  await r.run();
  assert.deepEqual(r.alerts, [{ reference, kind: 'inquiry', reason: 'delayed' }]);
  assert.equal(r.next(), start + 6 * day);
  await r.run();
  assert.deepEqual(r.alerts.at(-1), { reference, kind: 'inquiry', reason: 'expiring' });
  assert.ok(JSON.stringify([...r.rows.values()]).includes(sample.message));
  assert.equal(r.next(), start + 7 * day);
  await r.run();
  assert.ok(!JSON.stringify([...r.rows.values()]).includes(sample.email));
  assert.equal(r.next(), start + 30 * day);
  assert.equal(r.alerts.length, 2);
  await r.run();
  assert.equal(r.rows.size, 0);
  assert.equal(r.sends.length, 2);
});
test('suppressed acknowledgment alerts independently and only signed matching delivery removes content', async (t) => {
  const r = rehearsal(t);
  await r.accept();
  await r.run();
  assert.equal((await event(r, 'inquiry', 'delivered', 'sent-1', false)).status, 401);
  await event(r, 'inquiry', 'delivered', 'sent-2');
  await event(r, 'ack', 'suppressed', 'sent-2');
  await r.run();
  assert.deepEqual(r.alerts, [{ reference, kind: 'ack', reason: 'suppressed' }]);
  assert.ok(JSON.stringify([...r.rows.values()]).includes(sample.message));
  assert.equal((await event(r, 'inquiry', 'delivered', 'sent-1')).status, 200);
  await r.accept();
  await r.run();
  const remaining = JSON.stringify([...r.rows.values()]);
  assert.ok(remaining.includes('delivered'));
  for (const value of Object.values(sample)) assert.ok(!remaining.includes(value));
  assert.equal(r.sends.length, 2);
  assert.equal(r.alerts.length, 1);
});
test('retries only failed mail with backoff and keeps the original across duplicate queue delivery', async (t) => {
  const r = rehearsal(t, (n) => (n === 2 || n === 3 ? new Response(null, { status: 429 }) : null));
  await r.accept();
  await r.run();
  const retry = r.next();
  assert.ok(retry > Date.now());
  await r.accept();
  assert.equal(r.next(), retry);
  await r.run();
  assert.ok(r.next() - retry > retry - start);
  assert.ok(JSON.stringify([...r.rows.values()]).includes(sample.message));
  await r.run();
  assert.deepEqual(r.sends, ['inquiry/' + reference, ...Array(3).fill('ack/' + reference)]);
});
test('routes queued walkthroughs and sends only a reference back to the requester', async (t) => {
  const mail = [];
  const post = setup(t, {
    durableObjects: { Limit: 'Limit', Delivery: 'Delivery' },
    queueConsumers: { INBOX: { maxBatchSize: 1, maxBatchTimeout: 1 } },
    bindings: {
      OPEN: 'yes',
      SITE_KEY: 'test',
      SECRET: 'secret',
      WEBSITE_FROM: 'contact@website.example.org',
      WEBSITE_KEY: 'website-only',
      WEBHOOK_SECRET: 'whsec_AQID',
      ALERT_URL: 'https://alerts.example.org/',
    },
    outboundService: async (request) => {
      mail.push([
        request.url,
        request.headers.get('authorization'),
        request.headers.get('idempotency-key'),
        await request.json(),
      ]);
      return Response.json({ id: 'sent-' + mail.length });
    },
  });
  const { reference } = await (await post()).json();
  assert.ok(reference);
  for (let i = 0; i < 100 && mail.length < 2; i++)
    await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(mail.length, 2);
  const [original, ack] = mail;
  for (const [url, auth, key, body] of mail) {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(auth, 'Bearer website-only');
    assert.ok(key.includes(reference));
    assert.equal(body.from, 'contact@website.example.org');
  }
  assert.notEqual(original[2], ack[2]);
  assert.deepEqual(original[3].to, ['hello@leasebook.io']);
  assert.equal(original[3].reply_to, sample.email);
  for (const value of Object.values(sample)) assert.ok(original[3].text.includes(value));
  assert.deepEqual(ack[3].to, [sample.email]);
  assert.equal(ack[3].reply_to, 'hello@leasebook.io');
  assert.ok(ack[3].text.includes(reference));
  assert.match(ack[3].text, /one business day/);
  for (const value of Object.values(sample))
    assert.ok(!(ack[3].subject + ack[3].text).includes(value));
});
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
        hostname: response === 'wrong' ? 'elsewhere' : 'leasebook.io',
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
test('email-only contact rejects the same valid request that an enabled form queues', async (t) => {
  const queued = [];
  const outbound = [];
  function submit(queueProducers) {
    return setup(t, {
      ...fixture,
      queueProducers,
      queueConsumers: { INBOX: { maxBatchSize: 1, maxBatchTimeout: 1 } },
      serviceBindings: {
        SINK: async (request) => {
          queued.push(...(await request.json()));
          return new Response();
        },
      },
      outboundService: async (request) => {
        outbound.push(request.url);
        return new Response(null, { status: 503 });
      },
    });
  }

  const direct = submit([]);
  const refused = await direct();
  assert.equal(refused.status, 503);
  assert.deepEqual(await refused.json(), {});
  assert.deepEqual(queued, []);
  assert.deepEqual(outbound, []);

  const enabled = submit(['INBOX']);
  const accepted = await enabled();
  assert.equal(accepted.status, 202);
  const { reference } = await accepted.json();
  assert.ok(reference);
  for (let i = 0; i < 250 && !queued.length; i++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(queued, [{ ...sample, reference }]);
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
  modules: ['site/fixtures/inbox.mjs', 'site/worker.mjs', 'site/delivery.mjs'].map((path) => ({
    type: 'ESModule',
    path,
  })),
};
function setup(t, options = {}) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: fixture.modules.slice(1),
      compatibilityDate: '2026-06-01',
      durableObjects: { Limit: 'Limit', Delivery: 'Delivery' },
      queueProducers: ['INBOX'],
      ...options,
      bindings: {
        WEBSITE_FROM: 'tour@website.example.org',
        WEBSITE_KEY: 'test',
        WEBHOOK_SECRET: 'whsec_AQID',
        ALERT_URL: 'https://alerts.example.org/',
        ...(options.bindings ?? { OPEN: 'yes', SITE_KEY: 'test', SECRET: 'secret' }),
      },
    }),
  );
  t.after(() => mf.dispose());
  return (changes = {}, ip = '192.0.2.1') =>
    mf.dispatchFetch('https://leasebook.io/api/walkthrough', {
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
