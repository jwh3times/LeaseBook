const { crypto, fetch, URL, AbortSignal, Response, HTMLRewriter, TextEncoder } = globalThis;
const reply = (status, body = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

const bands = ['Just getting started', '1–50', '51–150', '151–300', '301+', 'Unsure'];
const sensitive =
  /\b(?:tenant|resident)\s+(?:name|address|phone|email|id|record)|\b(?:routing|account|credit card|social security)\s*(?:number|no\.?|#|:|\d)|\b\d{3}-\d{2}-\d{4}\b|(?:\d[ -]?){13,19}/i;
function validate(input) {
  if (!input || typeof input !== 'object' || input.website) return;
  const allowed = ['name', 'company', 'email', 'units', 'message', 'website', 'token'];
  if (
    Object.entries(input).some(
      ([key, value]) => !allowed.includes(key) || typeof value !== 'string',
    )
  )
    return;
  const { name = '', company = '', email = '', units, message = '', token = '' } = input;
  if (!bands.includes(units) || token.length > 2048 || message.length > 2000) return;
  if ([name, company, email].some((v) => !v.trim() || v.length > 254 || /[\r\n]/.test(v))) return;
  if (!/^[^\s@,;]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email.trim())) return;
  if (
    [name, company, email, message].some(
      (v) => /[<>\p{Cc}]/u.test(v.replace(/[\r\n\t]/g, '')) || sensitive.test(v),
    )
  )
    return;
  return {
    name: name.trim(),
    company: company.trim(),
    email: email.trim().toLowerCase(),
    units,
    message: message.trim(),
  };
}

async function verified(token, ip, host, secret) {
  if (!token) return false;
  const result = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret, response: token, remoteip: ip }),
    signal: AbortSignal.timeout(8000),
  });
  if (!result.ok) return false;
  const check = await result.json();
  return check.success === true && check.hostname === host && check.action === 'walkthrough';
}

export default {
  async fetch(request, env) {
    try {
      const enabled = env.OPEN === 'yes' && env.SITE_KEY && env.SECRET && env.INBOX && env.Limit;
      if (request.method === 'GET') {
        const asset = await env.ASSETS.fetch(request);
        if (!asset.headers.get('content-type')?.includes('text/html') || env.OPEN !== 'yes')
          return asset;
        const page = new HTMLRewriter()
          .on('#closed', {
            element(el) {
              el.remove();
            },
          })
          .on('#direct', {
            element(el) {
              el.removeAttribute('hidden');
            },
          })
          .on('#contact', {
            element(el) {
              if (enabled) el.setAttribute('data-open', 'yes');
            },
          })
          .transform(asset);
        page.headers.set('Cache-Control', 'no-store');
        return page;
      }
      if (!enabled) return reply(503);
      if (new URL(request.url).pathname !== '/api/walkthrough' || request.method !== 'POST')
        return reply(404);
      if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
        return reply(415);
      const length = Number(request.headers.get('content-length'));
      if (!length || length > 32768) return reply(413);
      const ip = request.headers.get('cf-connecting-ip');
      if (!ip) return reply(503);
      const bucket = env.Limit.get(env.Limit.idFromName(await digest('ip:' + ip)));
      const attempt = await bucket.fetch('https://internal/count');
      if (attempt.status === 429) return reply(429);
      const input = await request.json().catch(() => null);
      const data = validate(input);
      if (!data) return reply(400);
      if (
        attempt.status === 403 &&
        !(await verified(input.token, ip, new URL(request.url).hostname, env.SECRET))
      ) {
        return reply(403, { siteKey: env.SITE_KEY });
      }
      const key = await digest('email:' + data.email);
      return await env.Limit.get(env.Limit.idFromName(key)).fetch('https://internal/submit', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    } catch {
      return reply(503);
    }
  },
};

export class Limit {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }
  async alarm() {
    await this.state.storage.deleteAll();
  }
  async fetch(request) {
    if (request.method === 'GET') {
      return this.state.blockConcurrencyWhile(async () => {
        const store = this.state.storage;
        const count = ((await store.get('count')) ?? 0) + 1;
        if (count === 1) await store.setAlarm(Date.now() + 600000);
        if (count > Number(this.env.MAX_ATTEMPTS ?? 20)) return reply(429);
        await store.put('count', count);
        return reply(count > Number(this.env.CHALLENGE_AFTER ?? 3) ? 403 : 200);
      });
    }
    const data = await request.json();
    const fingerprint = await digest(JSON.stringify(data));
    return this.state.blockConcurrencyWhile(async () => {
      const store = this.state.storage;
      const previous = await store.get(fingerprint);
      if (previous?.accepted) return reply(202, { reference: previous.reference });
      const reference = previous?.reference ?? crypto.randomUUID();
      const size = (await store.list()).size;
      if (!previous && size >= Number(this.env.MAX_PER_EMAIL ?? 3)) return reply(429);
      if (!size) await store.setAlarm(Date.now() + 3600000);
      await store.put(fingerprint, { reference, accepted: false });
      try {
        await this.env.INBOX.send({ ...data, reference });
        await store.put(fingerprint, { reference, accepted: true });
        return reply(202, { reference });
      } catch {
        return reply(503);
      }
    });
  }
}
