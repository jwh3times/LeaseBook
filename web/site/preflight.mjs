import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
const { process, RegExp } = globalThis;

const day = 86400000;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value) => typeof value === 'string' && value.trim() !== '';
const list = (each) => (value) => Array.isArray(value) && value.every(each);

const written = [text, 'needs a value'];
const listed = [(value) => list(text)(value) && value.length > 0, 'needs at least one value'];
const answered = [(value) => typeof value === 'boolean', 'needs true or false'];
const exactly = (expected, otherwise) => [(value) => value === expected, otherwise];

const utc = (value) =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(value) ? Date.parse(value) : NaN;
const dated = [(value) => utc(value) > 0, 'needs a UTC time'];

const past = (now) => [(value) => utc(value) <= now, 'needs a UTC time in the past'];

const hosts = (each) => ({ apex: each, www: each, demo: each });
const settings = (expires) => ({
  addresses: hosts(listed),
  ownership: listed,
  // Before the first switch there may be no routes, Workers or rules to save.
  routes: [
    list((route) => text(route?.pattern) && text(route?.service)),
    'needs a pattern and service for each route',
  ],
  workers: [
    (value) => isRecord(value) && Object.values(value).every(text),
    'needs a version for each Worker',
  ],
  rules: [
    list(
      (rule) =>
        listed[0](rule?.hosts) &&
        Number.isInteger(rule.priority) &&
        typeof rule.enabled === 'boolean',
    ),
    'needs hosts, priority and enabled for each rule',
  ],
  proxied: hosts(answered),
  certificates: hosts({ binding: written, expires }),
  ttl: hosts([(value) => Number.isInteger(value) && value > 0, 'needs a lifetime in seconds']),
  destinations: { application: written, website: written },
});
const dns = {
  ns: listed,
  ds: listed,
  dnskey: listed,
  mx: listed,
  spf: listed,
  dkim: listed,
  dmarc: listed,
};
const demo = {
  binding: written,
  revision: written,
  access: written,
  books: written,
  jobs: written,
  statement: written,
};
const ready = exactly(true, 'is not ready');
const off = exactly(false, 'must be off');
const capacity = [
  ({ expected, available }) =>
    Number.isFinite(expected) &&
    Number.isFinite(available) &&
    expected > 0 &&
    expected <= available,
  'needs expected use within the available capacity',
];

// The website's own addresses. An account-level rule covering either one runs before the Worker.
const website = ['leasebook.io', 'www.leasebook.io'];
// Only a plain lowercase hostname, with * for any part, can be shown to miss both.
const elsewhere = (pattern) => {
  if (!/^[a-z0-9.*-]+$/.test(pattern)) return false;
  const match = new RegExp('^' + pattern.split('*').map(RegExp.escape).join('.*') + '$');
  return !website.some((host) => match.test(host));
};
const emailOnly = ['ASSETS', 'OPEN', 'Limit', 'Delivery'];

const baselineProof = { savedAt: dated, settings: settings(dated), dns, demo };
const observedProof = (resolvers, now) => ({
  observedAt: [
    (value) => utc(value) <= now && utc(value) >= now - day,
    'must be within the last 24 hours',
  ],
  // A managed certificate renews well before this. One this close has stopped renewing.
  settings: settings([(value) => utc(value) > now + 14 * day, 'must be more than 14 days away']),
  dns: {
    authoritative: dns,
    resolvers: Object.fromEntries(
      resolvers.map((name) => [
        name,
        { validated: exactly(true, 'did not validate DNSSEC'), ...dns },
      ]),
    ),
  },
  demo,
  reachable: { application: ready, website: ready, demo: ready },
  planned: {
    // A route covers the whole host. A custom domain names the host alone.
    routes: [
      (value) =>
        list(text)(value) &&
        isDeepStrictEqual(value.map((route) => route.replace(/\/\*$/, '')).sort(), website),
      'must be the apex and www only',
    ],
    workerFirst: exactly(true, 'must run the Worker before static assets'),
    applicationFallback: off,
    rules: [
      list(
        (rule) =>
          rule?.enabled === false || (listed[0](rule?.hosts) && rule.hosts.every(elsewhere)),
      ),
      'an enabled rule still covers the apex or www',
    ],
    logging: { credentials: off, queries: off },
    bindings: [
      (value) =>
        list((name) => emailOnly.includes(name))(value) &&
        value.includes('ASSETS') &&
        value.includes('OPEN'),
      'must hold only what email-only contact uses',
    ],
  },
  accepted: {
    demo: past(now),
    mailbox: { mfa: past(now), inbound: past(now), replies: past(now), retention: past(now) },
  },
  capacity: { requestsPerDay: capacity, cpuMsPerRequest: capacity, assetFiles: capacity },
  monthlyCost: exactly(0, 'needs a decision from the owner before provisioning'),
});

// Lists in any order are the same answer.
function canonical(value) {
  if (Array.isArray(value)) return value.map((each) => JSON.stringify(canonical(each))).sort();
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical(value[key])]),
  );
}

// Names every record that is absent, unusable or unlike the saved one. Values are never repeated:
// the files hold restricted configuration and the result may be pasted into a shared record.
function review(proof, value, path, saved) {
  if (!Array.isArray(proof))
    return Object.entries(proof).flatMap(([key, each]) =>
      review(each, value?.[key], path + '.' + key, saved?.[key]),
    );
  const [usable, otherwise] = proof;
  if (value === undefined || value === null) return [path + ': missing'];
  if (!usable(value)) return [path + ': ' + otherwise];
  return saved === undefined || isDeepStrictEqual(canonical(value), canonical(saved))
    ? []
    : [path + ': differs from the baseline'];
}

export function preflight(baseline, observed, now = Date.now()) {
  const resolvers = Object.keys(observed?.dns?.resolvers ?? {});
  const saved = {
    settings: baseline?.settings,
    demo: baseline?.demo,
    dns: {
      authoritative: baseline?.dns,
      resolvers: Object.fromEntries(resolvers.map((name) => [name, baseline?.dns])),
    },
  };
  const stops = [
    ...review(baselineProof, baseline, 'baseline'),
    ...review(observedProof(resolvers, now), observed, 'observed', saved),
  ];
  if (resolvers.length !== 2)
    stops.push('observed.dns.resolvers: needs exactly two external resolvers');
  if (utc(baseline?.savedAt) > utc(observed?.observedAt))
    stops.push('baseline.savedAt: must come before the observations');
  return { status: stops.length ? 'refused' : 'passed', stops };
}

function main(files) {
  if (files.length !== 2) throw new Error('Usage: preflight BASELINE OBSERVED');
  const names = ['baseline', 'observed'];
  const unreadable = [];
  const [baseline, observed] = files.map((file, index) => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      unreadable.push(names[index] + ': is not a readable JSON file');
    }
  });
  return unreadable.length
    ? { status: 'refused', stops: unreadable }
    : preflight(baseline, observed);
}

if (import.meta.main) {
  const result = main(process.argv.slice(2));
  globalThis.console.log(JSON.stringify(result, null, 2));
  if (result.status !== 'passed') process.exitCode = 1;
}
