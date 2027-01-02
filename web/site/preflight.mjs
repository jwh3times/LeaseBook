import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
const { process, RegExp } = globalThis;

const day = 86400000;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value) => typeof value === 'string' && value.trim() !== '';
const list = (each) => (value) => Array.isArray(value) && value.every(each);
const someText = (value) => list(text)(value) && value.length > 0;

// Each rule pairs a test for a usable value with what to say about any other.
const written = [text, 'needs a value'];
const listed = [someText, 'needs at least one value'];
const answered = [(value) => typeof value === 'boolean', 'needs true or false'];
const exactly = (expected, otherwise) => [(value) => value === expected, otherwise];

const utc = (value) =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(value) ? Date.parse(value) : NaN;
const dated = [(value) => utc(value) > 0, 'needs a UTC time'];

const recent = (now) => [
  (value) => utc(value) <= now && utc(value) >= now - 90 * day,
  'needs a UTC time in the last 90 days',
];

const hosts = (each) => ({ apex: each, www: each, demo: each });
// Before the first switch there may be no routes, Workers or rules to save.
const savedRoutes = list((route) => text(route?.pattern) && text(route?.service));
// Enough to put a redirect back as it was.
const savedRules = list(
  (rule) =>
    someText(rule?.hosts) &&
    Number.isInteger(rule.priority) &&
    typeof rule.enabled === 'boolean' &&
    text(rule.target) &&
    [301, 302, 303, 307, 308].includes(rule.status),
);
const settings = (expires) => ({
  addresses: hosts(listed),
  ownership: listed,
  routes: [savedRoutes, 'needs a pattern and service for each route'],
  workers: [
    (value) => isRecord(value) && Object.values(value).every(text),
    'needs a version for each Worker',
  ],
  rules: [savedRules, 'needs hosts, priority, enabled, target and redirect status for each rule'],
  proxied: hosts(answered),
  certificates: hosts({ binding: written, expires }),
  // The provider stores "automatic" as 1, which says nothing about how long answers are kept.
  ttl: hosts([(value) => Number.isInteger(value) && value > 1, 'needs a lifetime in seconds']),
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
const amount = [(value) => Number.isFinite(value) && value > 0, 'needs a number above 0'];
const use = { expected: amount, available: amount };
const capacity = { requestsPerDay: use, cpuMsPerRequest: use, assetFiles: use };
const resolver = { validated: exactly(true, 'did not validate DNSSEC'), ...dns };

// The website's own addresses. An account-level rule covering either one runs before the Worker,
// and a more specific route on either one wins over the website's.
const website = ['leasebook.io', 'www.leasebook.io'];
// Only a full lowercase hostname, or *. before one, can be shown to miss both.
const elsewhere = (pattern) => {
  if (!/^(\*\.)?([a-z0-9-]+\.)+[a-z0-9-]+$/.test(pattern)) return false;
  const match = new RegExp('^' + pattern.split('*').map(RegExp.escape).join('.*') + '$');
  return !website.some((host) => match.test(host));
};
const ruleElsewhere = (rule) => someText(rule?.hosts) && rule.hosts.every(elsewhere);
const routeElsewhere = (pattern) => elsewhere(pattern.replace(/^https?:\/\//, '').split('/')[0]);
const emailOnly = ['ASSETS', 'OPEN', 'Limit', 'Delivery'];

const baselineProof = { savedAt: dated, settings: settings(dated), dns, demo };
const observedProof = (now) => ({
  observedAt: [
    (value) => utc(value) <= now && utc(value) >= now - day,
    'must be within the last 24 hours',
  ],
  // A managed certificate renews well before this. One this close has stopped renewing.
  settings: settings([(value) => utc(value) > now + 14 * day, 'must be more than 14 days away']),
  dns: {
    authoritative: dns,
    resolvers: { first: resolver, second: resolver },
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
    removedRoutes: [list(text), 'needs a list of route patterns'],
    workerFirst: exactly(true, 'must run the Worker before static assets'),
    applicationFallback: off,
    rules: [
      list((rule) => rule?.enabled === false || ruleElsewhere(rule)),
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
    demo: recent(now),
    mailbox: {
      mfa: recent(now),
      inbound: recent(now),
      replies: recent(now),
      retention: recent(now),
    },
  },
  capacity,
  monthlyCost: exactly(0, 'must be 0, so take any charge to the owner before provisioning'),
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

// Servers may write the same name or digest in another case, or with a final dot.
const tidy = (answers) =>
  isRecord(answers)
    ? Object.fromEntries(
        Object.entries(answers).map(([record, values]) => [
          record,
          ['ns', 'mx', 'ds'].includes(record) && list(text)(values)
            ? values.map((value) => value.toLowerCase().replace(/\.$/, ''))
            : values,
        ]),
      )
    : answers;

// What one record alone cannot show.
function contradictions(baseline, observed) {
  const stops = [];
  const { settings: live, planned } = observed ?? {};
  const destinations = baseline?.settings?.destinations;
  if (
    text(destinations?.application) &&
    isDeepStrictEqual(destinations.application, destinations.website)
  )
    stops.push('baseline.settings.destinations: application and website must differ');
  if (utc(baseline?.savedAt) > utc(observed?.observedAt))
    stops.push('baseline.savedAt: must come before the observations');
  const known = ['first', 'second'];
  if (Object.keys(observed?.dns?.resolvers ?? {}).some((name) => !known.includes(name)))
    stops.push('observed.dns.resolvers: must hold only first and second');
  for (const name of Object.keys(capacity)) {
    const { expected, available } = observed?.capacity?.[name] ?? {};
    if (expected > available)
      stops.push('observed.capacity.' + name + ': expected use is above the available capacity');
  }

  // A live route or rule on these hosts that the plan leaves out may simply have been missed.
  const names = planned?.removedRoutes;
  if (savedRoutes(live?.routes) && list(text)(names)) {
    const kept = live.routes.filter(
      ({ pattern }) => !routeElsewhere(pattern) && !names.includes(pattern),
    );
    if (kept.length)
      stops.push('observed.planned.removedRoutes: must name every live route on the apex or www');
  }
  if (savedRules(live?.rules) && Array.isArray(planned?.rules)) {
    const same = (one, other) =>
      one.priority === other?.priority &&
      isDeepStrictEqual(canonical(one.hosts), canonical(other.hosts));
    const kept = live.rules.filter(
      (rule) =>
        rule.enabled && !ruleElsewhere(rule) && !planned.rules.some((each) => same(rule, each)),
    );
    if (kept.length)
      stops.push('observed.planned.rules: must turn off every live rule on the apex or www');
  }
  return stops;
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
  const answers = tidy(baseline?.dns);
  const { authoritative, resolvers } = observed?.dns ?? {};
  const seen = {
    ...observed,
    dns: {
      authoritative: tidy(authoritative),
      resolvers: { first: tidy(resolvers?.first), second: tidy(resolvers?.second) },
    },
  };
  const saved = {
    settings: baseline?.settings,
    demo: baseline?.demo,
    dns: { authoritative: answers, resolvers: { first: answers, second: answers } },
  };
  const stops = [
    ...review(baselineProof, baseline, 'baseline'),
    ...review(observedProof(now), seen, 'observed', saved),
    ...contradictions(baseline, observed),
  ];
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
