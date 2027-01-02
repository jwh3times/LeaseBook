import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { afterSwitch, beforeSwitch, edge } from './fixtures/edge.ts';
import { preflight } from './preflight.mjs';

const { process } = globalThis;
const day = 86400000;
const now = Date.parse('2027-02-01T15:00:00Z');

// Synthetic records in the form an operator keeps. Documentation addresses and names only.
function records(at = now) {
  const time = (offset) => new Date(at + offset).toISOString();
  const settings = {
    addresses: { apex: ['192.0.2.10'], www: ['192.0.2.20', '192.0.2.21'], demo: ['192.0.2.30'] },
    ownership: ['asuid=synthetic-ownership'],
    routes: [],
    workers: {},
    rules: [
      {
        hosts: ['www.leasebook.io'],
        priority: 1,
        enabled: true,
        target: 'https://leasebook.io',
        status: 301,
      },
    ],
    proxied: { apex: false, www: true, demo: false },
    certificates: {
      apex: { binding: 'apex-synthetic', expires: time(60 * day) },
      www: { binding: 'www-synthetic', expires: time(50 * day) },
      demo: { binding: 'demo-synthetic', expires: time(40 * day) },
    },
    ttl: { apex: 300, www: 300, demo: 600 },
    destinations: { application: 'application.example.org', website: 'website.example.org' },
  };
  const dns = {
    ns: ['ada.ns.example.org', 'bob.ns.example.org'],
    ds: ['2371 13 2 synthetic-ds'],
    dnskey: ['257 3 13 synthetic-key'],
    mx: ['10 mx1.example.org', '20 mx2.example.org'],
    spf: ['v=spf1 include:example.org -all'],
    dkim: ['one._domainkey synthetic-dkim'],
    dmarc: ['v=DMARC1; p=reject'],
  };
  const demo = {
    binding: 'demo-binding',
    revision: 'demo--0000001',
    access: 'sign-in required',
    books: 'synthetic-books-digest',
    jobs: 'nightly sweep succeeded',
    statement: 'synthetic-statement-digest',
  };
  const all = {
    baseline: { savedAt: time(-2 * day), settings, dns, demo },
    observed: {
      observedAt: time(-3600000),
      settings,
      dns: {
        authoritative: dns,
        resolvers: { first: { validated: true, ...dns }, second: { validated: true, ...dns } },
      },
      demo,
      reachable: { application: true, website: true, demo: true },
      planned: {
        routes: ['leasebook.io/*', 'www.leasebook.io/*'],
        removedRoutes: [],
        workerFirst: true,
        applicationFallback: false,
        rules: [{ hosts: ['www.leasebook.io'], priority: 1, enabled: false }],
        logging: { credentials: false, queries: false },
        bindings: ['ASSETS', 'OPEN'],
      },
      accepted: {
        demo: time(-5 * day),
        mailbox: {
          mfa: time(-4 * day),
          inbound: time(-4 * day),
          replies: time(-4 * day),
          retention: time(-4 * day),
        },
      },
      capacity: {
        requestsPerDay: { expected: 5000, available: 90000 },
        cpuMsPerRequest: { expected: 3, available: 10 },
        assetFiles: { expected: 12, available: 20000 },
      },
      monthlyCost: 0,
    },
  };
  // The two files share no objects, so a test can change one alone.
  return JSON.parse(JSON.stringify(all));
}

const plain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
function leaves(value, path = []) {
  return plain(value) && Object.keys(value).length
    ? Object.entries(value).flatMap(([key, child]) => leaves(child, [...path, key]))
    : [path];
}
const parent = (root, path) => path.slice(0, -1).reduce((node, key) => node[key], root);

function refusal(change, at = now) {
  const { baseline, observed } = records();
  change(observed, baseline);
  const result = preflight(baseline, observed, at);
  assert.equal(result.status, 'refused', change.toString());
  return result.stops;
}

test('complete, matching proof passes', () => {
  const { baseline, observed } = records();
  // Resolvers may list the same answers in another order, case or absolute form.
  const { second } = observed.dns.resolvers;
  second.mx.reverse();
  second.mx[0] = '20 MX2.example.org.';
  second.ns = ['Bob.ns.example.org.', 'ada.ns.example.org'];
  second.ds = ['2371 13 2 SYNTHETIC-DS'];
  assert.deepEqual(preflight(baseline, observed, now), { status: 'passed', stops: [] });
});

test('each missing piece of proof stops the switch and is named', () => {
  let checked = 0;
  for (const file of ['baseline', 'observed']) {
    for (const path of leaves(records()[file])) {
      const all = records();
      delete parent(all[file], path)[path.at(-1)];
      const { status, stops } = preflight(all.baseline, all.observed, now);
      const name = [file, ...path].join('.');
      assert.equal(status, 'refused', name);
      assert.ok(
        stops.some((stop) => stop.startsWith(name + ': ')),
        name + ' not named in ' + stops.join(' | '),
      );
      checked++;
    }
  }
  assert.ok(checked > 80, String(checked));
  // Two empty files list every record to collect.
  const all = ['baseline', 'observed'].flatMap((file) =>
    leaves(records()[file]).map((path) => [file, ...path].join('.') + ': missing'),
  );
  for (const nothing of [{}, null]) {
    const empty = preflight(nothing, nothing, now);
    assert.equal(empty.status, 'refused');
    assert.deepEqual(empty.stops.toSorted(), all.toSorted());
  }
});

test('an unusable value recorded in both files is not proof', () => {
  const rule = records().baseline.settings.rules[0];
  const cases = [
    ['demo.books', ' ', 'needs a value'],
    ['settings.addresses.apex', [], 'needs at least one value'],
    ['settings.proxied.www', 'yes', 'needs true or false'],
    ['settings.ttl.www', 0, 'needs a lifetime in seconds'],
    // The provider's setting for "automatic", not a lifetime.
    ['settings.ttl.www', 1, 'needs a lifetime in seconds'],
    ['settings.ttl.www', '300', 'needs a lifetime in seconds'],
    [
      'settings.routes',
      [{ pattern: 'leasebook.io/*' }],
      'needs a pattern and service for each route',
    ],
    ['settings.workers', { website: '' }, 'needs a version for each Worker'],
    ...[
      { hosts: [] },
      { priority: '1' },
      { enabled: 'yes' },
      { target: '' },
      { status: 200 },
      { status: undefined },
    ].map((change) => [
      'settings.rules',
      [{ ...rule, ...change }],
      'needs hosts, priority, enabled, target and redirect status for each rule',
    ]),
  ];
  for (const [path, value, reason] of cases)
    assert.deepEqual(
      refusal((observed, baseline) => {
        for (const record of [observed, baseline]) {
          const keys = path.split('.');
          parent(record, keys)[keys.at(-1)] = value;
        }
      }),
      ['baseline', 'observed'].map((file) => file + '.' + path + ': ' + reason),
    );
  for (const savedAt of ['yesterday', '2027-01-30T15:00:00'])
    assert.deepEqual(
      refusal((observed, baseline) => (baseline.savedAt = savedAt)),
      ['baseline.savedAt: needs a UTC time'],
    );
});

test('a rollback needs two different destinations', () => {
  assert.deepEqual(
    refusal((observed, baseline) => {
      for (const { settings } of [observed, baseline])
        settings.destinations.application = settings.destinations.website;
    }),
    ['baseline.settings.destinations: application and website must differ'],
  );
});

test('any unexplained change since the baseline stops the switch', () => {
  let checked = 0;
  const changed = (value) => {
    if (typeof value === 'boolean') return !value;
    if (typeof value === 'number') return value + 1;
    // A date must stay a usable date, or this would only prove the format check.
    if (/^\d{4}-.*Z$/.test(value)) return new Date(Date.parse(value) + day).toISOString();
    return value + '-changed';
  };
  const expect = (path, apply) => {
    assert.ok(
      refusal(apply).some((stop) => stop === path + ': differs from the baseline'),
      path,
    );
    checked++;
  };
  const { baseline } = records();
  for (const path of [
    ...leaves({ settings: baseline.settings }),
    ...leaves({ demo: baseline.demo }),
  ]) {
    expect(['observed', ...path].join('.'), (observed) => {
      const holder = parent(observed, path);
      const key = path.at(-1);
      const value = holder[key];
      if (key === 'routes') value.push({ pattern: 'leasebook.io/*', service: 'unexpected' });
      else if (key === 'workers') value.unexpected = 'version';
      else if (key === 'rules') value[0].priority = 2;
      else holder[key] = Array.isArray(value) ? value.map(changed) : changed(value);
    });
  }
  for (const source of ['authoritative', 'resolvers.first', 'resolvers.second'])
    for (const record of ['ns', 'ds', 'dnskey', 'mx', 'spf', 'dkim', 'dmarc'])
      expect(['observed.dns', source, record].join('.'), (observed) => {
        const answers = source.split('.').reduce((node, key) => node[key], observed.dns);
        answers[record].push('unexpected answer');
      });
  assert.equal(checked, 21 + 6 + 21);
});

test('DNS needs two external resolvers that each validated the answers', () => {
  // Keys are case-sensitive, unlike names.
  for (const record of ['dnskey', 'dkim'])
    assert.deepEqual(
      refusal((o) => {
        const { first } = o.dns.resolvers;
        first[record] = first[record].map((value) => value.toUpperCase());
      }),
      ['observed.dns.resolvers.first.' + record + ': differs from the baseline'],
    );
  assert.deepEqual(
    refusal((o) => (o.dns.resolvers.second.validated = false)),
    ['observed.dns.resolvers.second.validated: did not validate DNSSEC'],
  );
  assert.equal(refusal((o) => delete o.dns.resolvers.second).length, 8);
  // A third could disagree unseen. Its name is the operator's own, so it is not repeated either.
  assert.deepEqual(
    refusal((o) => (o.dns.resolvers['private-name'] = o.dns.resolvers.first)),
    ['observed.dns.resolvers: must hold only first and second'],
  );
});

test('old observations, future acceptance and certificates near expiry are not proof', () => {
  const minute = 60000;
  const observedAt = (offset) => (o) => (o.observedAt = new Date(now + offset).toISOString());
  const stale = ['observed.observedAt: must be within the last 24 hours'];
  assert.deepEqual(refusal(observedAt(-day - minute)), stale);
  assert.deepEqual(refusal(observedAt(minute)), stale);
  assert.deepEqual(
    refusal((o, b) => (b.savedAt = new Date(now - minute).toISOString())),
    ['baseline.savedAt: must come before the observations'],
  );
  for (const path of [
    'demo',
    'mailbox.mfa',
    'mailbox.inbound',
    'mailbox.replies',
    'mailbox.retention',
  ])
    for (const offset of [minute, -90 * day - minute])
      assert.deepEqual(
        refusal((o) => {
          const keys = path.split('.');
          parent(o.accepted, keys)[keys.at(-1)] = new Date(now + offset).toISOString();
        }),
        ['observed.accepted.' + path + ': needs a UTC time in the last 90 days'],
      );
  // Both records agree, so only the time left can stop this.
  const expiring = (left) => (o, b) => {
    for (const record of [o, b])
      record.settings.certificates.www.expires = new Date(now + left).toISOString();
  };
  assert.deepEqual(refusal(expiring(14 * day)), [
    'observed.settings.certificates.www.expires: must be more than 14 days away',
  ]);
  const { baseline, observed } = records();
  expiring(14 * day + minute)(observed, baseline);
  assert.equal(preflight(baseline, observed, now).status, 'passed');
});

test('a demo or destination that is not ready stops the switch', () => {
  for (const name of ['application', 'website', 'demo'])
    assert.deepEqual(
      refusal((o) => (o.reachable[name] = false)),
      ['observed.reachable.' + name + ': is not ready'],
    );
});

test('added cost and use beyond the account go to the owner', () => {
  for (const name of ['requestsPerDay', 'cpuMsPerRequest', 'assetFiles'])
    assert.deepEqual(
      refusal((o) => (o.capacity[name].expected = o.capacity[name].available + 1)),
      ['observed.capacity.' + name + ': expected use is above the available capacity'],
    );
  const owner = [
    'observed.monthlyCost: must be 0, so take any charge to the owner before provisioning',
  ];
  assert.deepEqual(
    refusal((o) => (o.monthlyCost = 5)),
    owner,
  );
  assert.deepEqual(
    refusal((o) => (o.monthlyCost = '0')),
    owner,
  );
  for (const [use, reason] of [
    [{ expected: 90001, available: 90000 }, ': expected use is above the available capacity'],
    [{ expected: 0, available: 90000 }, '.expected: needs a number above 0'],
    [{ expected: '9', available: 90 }, '.expected: needs a number above 0'],
    [{ expected: 9, available: '90' }, '.available: needs a number above 0'],
  ])
    assert.deepEqual(
      refusal((o) => (o.capacity.requestsPerDay = use)),
      ['observed.capacity.requestsPerDay' + reason],
    );
});

test('a plan that logs or reaches beyond email-only contact is refused', () => {
  for (const kind of ['credentials', 'queries'])
    assert.deepEqual(
      refusal((o) => (o.planned.logging[kind] = true)),
      ['observed.planned.logging.' + kind + ': must be off'],
    );
  const only = ['observed.planned.bindings: must hold only what email-only contact uses'];
  for (const binding of ['BOOKS', 'INBOX', 'ConnectionStrings__Default'])
    assert.deepEqual(
      refusal((o) => o.planned.bindings.push(binding)),
      only,
    );
  for (const bindings of [['ASSETS'], ['OPEN']])
    assert.deepEqual(
      refusal((o) => (o.planned.bindings = bindings)),
      only,
    );
  const drained = records();
  drained.observed.planned.bindings.push('Limit', 'Delivery');
  assert.equal(preflight(drained.baseline, drained.observed, now).status, 'passed');
  assert.deepEqual(
    refusal((o) => (o.planned.workerFirst = ['/dashboard'])),
    ['observed.planned.workerFirst: must run the Worker before static assets'],
  );
});

// Each routing mistake runs on the local edge as well, so a refusal stands for a real fault.
test('routing mistakes that reach the application or copy a query are refused', async (t) => {
  const site = edge(beforeSwitch);
  t.after(() => site.dispose());
  const probe = '/dashboard?probe=rollback';

  await site.route({ ...afterSwitch, redirect: true });
  const copied = await site.visit('www.leasebook.io' + probe);
  assert.equal(copied.headers.get('location'), 'https://leasebook.io' + probe);
  const rules = 'observed.planned.rules: an enabled rule still covers the apex or www';
  for (const host of ['www.leasebook.io', 'leasebook.io', '*.leasebook.io', '*'])
    assert.deepEqual(
      refusal((o) => o.planned.rules.push({ hosts: [host], priority: 1, enabled: true })),
      [rules],
    );
  assert.deepEqual(
    refusal((o) => o.planned.rules.push({ hosts: ['status.leasebook.io', 'www.leasebook.io'] })),
    [rules],
  );
  // A rule that names no host, or cannot be read as one, may cover everything.
  for (const hosts of [
    [],
    undefined,
    ['https://www.leasebook.io/*'],
    ['WWW.leasebook.io'],
    ['www.leasebook.io.'],
    ['.leasebook.io'],
    ['*leasebook.io'],
    ['www'],
  ])
    assert.deepEqual(
      refusal((o) => o.planned.rules.push({ hosts, priority: 1, enabled: true })),
      [rules],
    );
  // Leaving a live rule out of the plan is not a decision to turn it off.
  const live = ['observed.planned.rules: must turn off every live rule on the apex or www'];
  for (const planned of [
    [],
    [{ hosts: ['www.leasebook.io'], priority: 2, enabled: false }],
    [{ hosts: ['leasebook.io'], priority: 1, enabled: false }],
  ])
    assert.deepEqual(
      refusal((o) => (o.planned.rules = planned)),
      live,
    );
  const { baseline, observed } = records();
  observed.planned.rules = [
    { hosts: ['www.leasebook.io'], priority: 1, enabled: false },
    { hosts: ['status.leasebook.io'], priority: 2, enabled: true },
  ];
  assert.equal(preflight(baseline, observed, now).status, 'passed');

  // A more specific route left on the apex wins over the website's own.
  await site.route({ ...afterSwitch, application: ['leasebook.io/dashboard*'] });
  assert.equal(await (await site.visit('leasebook.io' + probe)).text(), 'Previous application');
  assert.deepEqual(site.books.splice(0), ['https://leasebook.io' + probe]);
  const leftover = (pattern) => (observed, baseline) => {
    for (const { settings } of [observed, baseline])
      settings.routes = [{ pattern, service: 'application' }];
  };
  for (const pattern of [
    'leasebook.io/dashboard*',
    'https://www.leasebook.io/owners',
    'leasebook.io',
    '*.leasebook.io/*',
    '*leasebook.io/*',
    '*/*',
    'LeaseBook.io/*',
  ]) {
    assert.deepEqual(refusal(leftover(pattern)), [
      'observed.planned.removedRoutes: must name every live route on the apex or www',
    ]);
    const named = records();
    leftover(pattern)(named.observed, named.baseline);
    named.observed.planned.removedRoutes = [pattern];
    assert.equal(preflight(named.baseline, named.observed, now).status, 'passed', pattern);
  }
  // Naming one leftover route does not excuse another.
  assert.deepEqual(
    refusal((o, b) => {
      for (const { settings } of [o, b])
        settings.routes = ['leasebook.io/dashboard*', 'leasebook.io/owners*'].map((pattern) => ({
          pattern,
          service: 'application',
        }));
      o.planned.removedRoutes = ['leasebook.io/dashboard*'];
    }),
    ['observed.planned.removedRoutes: must name every live route on the apex or www'],
  );
  for (const pattern of ['status.leasebook.io/*', 'https://status.leasebook.io/*']) {
    const unrelated = records();
    leftover(pattern)(unrelated.observed, unrelated.baseline);
    assert.equal(preflight(unrelated.baseline, unrelated.observed, now).status, 'passed', pattern);
  }

  await site.route({ ...afterSwitch, application: ['*.leasebook.io/*'] });
  assert.equal(await (await site.visit('other.leasebook.io/')).text(), 'Previous application');
  assert.deepEqual(site.books, ['https://other.leasebook.io/']);
  assert.deepEqual(
    refusal((o) => (o.planned.applicationFallback = true)),
    ['observed.planned.applicationFallback: must be off'],
  );

  await site.route({ ...afterSwitch, website: ['leasebook.io/*', '*.leasebook.io/*'] });
  assert.equal((await site.visit('other.leasebook.io/')).status, 404);
  const routes = ['observed.planned.routes: must be the apex and www only'];
  for (const planned of [
    ['leasebook.io/*', '*.leasebook.io/*'],
    ['leasebook.io/*', 'www.leasebook.io/*', 'demo.leasebook.io/*'],
    ['leasebook.io/*'],
    ['leasebook.io/*', 'www.leasebook.io/dashboard'],
  ])
    assert.deepEqual(
      refusal((o) => (o.planned.routes = planned)),
      routes,
    );

  await site.route(afterSwitch);
  assert.equal((await site.visit('www.leasebook.io' + probe)).status, 404);
  assert.equal((await site.visit('other.leasebook.io/')).status, 530);
  // Custom domains name the host alone.
  const custom = records();
  custom.observed.planned.routes = ['www.leasebook.io', 'leasebook.io'];
  assert.equal(preflight(custom.baseline, custom.observed, now).status, 'passed');
});

test('the command reports a pass or a refusal without repeating any recorded value', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'preflight-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = [join(dir, 'baseline.local'), join(dir, 'observed.local')];
  const run = (...args) =>
    spawnSync(process.execPath, [join(import.meta.dirname, 'preflight.mjs'), ...args], {
      encoding: 'utf8',
    });
  const { baseline, observed } = records(Date.now());
  const save = () => {
    writeFileSync(files[0], JSON.stringify(baseline));
    writeFileSync(files[1], JSON.stringify(observed));
  };
  save();
  const passed = run(...files);
  assert.equal(passed.status, 0, passed.stderr);
  assert.deepEqual(JSON.parse(passed.stdout), { status: 'passed', stops: [] });

  observed.settings.addresses.apex = ['198.51.100.77'];
  observed.dns.authoritative.mx = ['10 secret-mx.example.net'];
  save();
  const stopped = run(...files);
  assert.equal(stopped.status, 1);
  assert.deepEqual(JSON.parse(stopped.stdout), {
    status: 'refused',
    stops: [
      'observed.settings.addresses.apex: differs from the baseline',
      'observed.dns.authoritative.mx: differs from the baseline',
    ],
  });

  // A parser error would quote the file it failed on.
  writeFileSync(files[1], '{"dkim": restricted-value');
  const unreadable = run(...files);
  assert.equal(unreadable.status, 1);
  assert.deepEqual(JSON.parse(unreadable.stdout), {
    status: 'refused',
    stops: ['observed: is not a readable JSON file'],
  });
  assert.equal(unreadable.stderr, '');
  assert.equal(run(files[0]).status, 1);
  assert.match(run(files[0]).stderr, /Usage/);
});
