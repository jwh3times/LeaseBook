import assert from 'node:assert/strict';
import { test } from 'node:test';
import { after, before, edge } from './fixtures/edge.ts';

const landings = [
  '/dashboard',
  '/properties',
  '/owners',
  '/tenants',
  '/reports',
  '/operations',
  '/banking',
];
const refused = [
  '/login',
  '/account/security',
  '/forgot-password',
  '/reset',
  '/reset?code=test',
  '/portal/enroll',
  '/portal/enroll?token=test',
  '/owners/42',
  '/tenants/42',
  '/tenants/42?tab=ledger',
  '/signup',
  '/unknown',
  '/?token=test',
  '/dashboard?code=test',
  '/dashboard/',
  '/%64ashboard',
  '//dashboard',
  // Assets that exist would answer these if the Worker did not run first.
  '/index.html',
];

function local(t, routing) {
  const site = edge(routing);
  t.after(() => site.dispose());
  return site;
}

test('the Worker answers ahead of its assets on the apex and www alone', async (t) => {
  const site = local(t, after);
  const redirects = async (source, target) => {
    for (const method of ['GET', 'HEAD']) {
      const response = await site.visit(source, {
        method,
        headers: { Cookie: 'LeaseBook.Auth=synthetic' },
      });
      assert.equal(response.status, 302, source);
      assert.equal(response.headers.get('location'), target, source);
      assert.equal(response.headers.get('cache-control'), 'no-store', source);
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer', source);
      assert.equal(response.headers.has('set-cookie'), false, source);
    }
  };
  await redirects('www.leasebook.io/', 'https://leasebook.io/#');
  for (const path of landings) {
    await redirects('www.leasebook.io' + path, 'https://leasebook.io' + path + '#');
    await redirects('leasebook.io' + path, 'https://demo.leasebook.io/login#');
  }

  for (const host of ['leasebook.io', 'www.leasebook.io']) {
    for (const [path, method] of [
      ...refused.map((path) => [path, 'GET']),
      ['/dashboard', 'POST'],
      ['/api/signup', 'POST'],
    ]) {
      const response = await site.visit(host + path, { method });
      assert.equal(response.status, 404, method + ' ' + host + path);
      assert.equal(response.headers.has('location'), false, host + path);
    }
  }
  assert.equal((await site.visit('www.leasebook.io/mark.png')).status, 404);
  assert.equal(
    (await site.visit('www.leasebook.io/api/walkthrough', { method: 'POST' })).status,
    404,
  );

  const home = await site.visit('leasebook.io/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Accounting you can trust/);
  assert.equal(
    (await site.visit('leasebook.io/mark.png')).headers.get('content-type'),
    'image/png',
  );

  assert.equal(await (await site.visit('demo.leasebook.io/login')).text(), 'Demo sign-in');
  assert.equal((await site.visit('other.leasebook.io/')).status, 530);

  // Even if a demo address were routed here by mistake, the Worker must not answer for it.
  await site.route({ ...after, website: [...after.website, 'demo.leasebook.io/dashboard'] });
  const misrouted = await site.visit('demo.leasebook.io/dashboard');
  assert.equal(misrouted.status, 404);
  assert.equal(misrouted.headers.has('location'), false);
  assert.deepEqual(site.books, []);
});

test('the independent demo is the same before, during and after a switch that is undone', async (t) => {
  const site = local(t, before);
  assert.equal(await (await site.visit('leasebook.io/')).text(), 'Previous application');
  const saved = await site.evidence();
  assert.ok(saved.books && saved.statement);

  await site.route(after);
  assert.match(await (await site.visit('leasebook.io/')).text(), /Accounting you can trust/);
  assert.deepEqual(await site.evidence(), saved);

  await site.route(before);
  assert.equal(await (await site.visit('leasebook.io/')).text(), 'Previous application');
  assert.deepEqual(await site.evidence(), saved);

  // The evidence must be able to show a difference.
  await site.visit('demo.leasebook.io/entries', { method: 'POST' });
  assert.notEqual((await site.evidence()).books, saved.books);
});
