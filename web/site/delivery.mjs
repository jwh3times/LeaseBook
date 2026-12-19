const { Response, AbortSignal, crypto, TextEncoder, atob, URL } = globalThis;
const mailbox = 'hello@leasebook.io';
export function separateSender(address) {
  return Boolean(address && !/[\s<>]/.test(address) && address.toLowerCase() !== mailbox);
}
const minute = 60000;
const hour = 60 * minute;
const day = 24 * hour;
const kinds = ['inquiry', 'ack'];
function replyBy(received) {
  const due = new Date(received + day);
  while ([0, 6].includes(due.getUTCDay())) due.setUTCDate(due.getUTCDate() + 1);
  return due.toISOString();
}

// Resend signs the exact body with Svix. Do not parse or route it before verification.
function decode(value) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
async function verified(request, body, secret) {
  const id = request.headers.get('svix-id');
  const timestamp = request.headers.get('svix-timestamp');
  if (
    !secret?.startsWith('whsec_') ||
    !id ||
    !/^\d+$/.test(timestamp) ||
    Math.abs(Date.now() - Number(timestamp) * 1000) > 5 * minute
  )
    return false;
  const key = await crypto.subtle.importKey(
    'raw',
    decode(secret.slice(6)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const bytes = new TextEncoder().encode(id + '.' + timestamp + '.' + body);
  for (const entry of (request.headers.get('svix-signature') ?? '').split(' ')) {
    if (
      /^v1,[A-Za-z0-9+/]{43}=$/.test(entry) &&
      (await crypto.subtle.verify('HMAC', key, decode(entry.slice(3)), bytes))
    )
      return true;
  }
  return false;
}
export async function mailEvent(request, env) {
  if (Number(request.headers.get('content-length')) > 65536)
    return new Response(null, { status: 413 });
  const body = await request.text();
  if (!(await verified(request, body, env.WEBHOOK_SECRET)))
    return new Response(null, { status: 401 });
  const { data, type } = JSON.parse(body);
  const { reference, kind } = data?.tags ?? {};
  if (
    !kinds.includes(kind) ||
    !reference ||
    !data.email_id ||
    ![
      'email.delivered',
      'email.delivery_delayed',
      'email.failed',
      'email.bounced',
      'email.complained',
      'email.suppressed',
    ].includes(type)
  )
    return new Response();
  return delivery(env, reference).fetch('https://internal/event', {
    method: 'POST',
    body: JSON.stringify({ kind, id: data.email_id, status: type.slice(6) }),
  });
}

function delivery(env, reference) {
  return env.Delivery.get(env.Delivery.idFromName(reference));
}

export async function consume(batch, env) {
  for (const message of batch.messages) {
    const response = await delivery(env, message.body.reference).fetch('https://internal/accept', {
      method: 'POST',
      body: JSON.stringify({ request: message.body, received: message.timestamp.getTime() }),
    });
    if (response.ok) message.ack();
    else message.retry();
  }
}

async function send(env, record, kind) {
  if (!separateSender(env.WEBSITE_FROM)) return { status: 'failed' };
  const { reference, request } = record;
  const original = kind === 'inquiry';
  const response = await globalThis.fetch('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(4000),
    headers: {
      Authorization: 'Bearer ' + env.WEBSITE_KEY,
      'Content-Type': 'application/json',
      'Idempotency-Key': kind + '/' + reference,
    },
    body: JSON.stringify({
      from: env.WEBSITE_FROM,
      to: [original ? mailbox : request.email],
      reply_to: original ? request.email : mailbox,
      subject: (original ? 'Walkthrough request ' : 'Walkthrough receipt ') + reference,
      text: original
        ? [
            'Reference: ' + reference,
            'Reply by: ' + replyBy(record.received),
            'Name: ' + request.name,
            'Email: ' + request.email,
            'Company: ' + request.company,
            'Units: ' + request.units,
            '',
            request.message,
          ].join('\n')
        : 'Your walkthrough reference is ' +
          reference +
          '. We aim to reply within one business day.',
      tags: [
        { name: 'reference', value: reference },
        { name: 'kind', value: kind },
      ],
    }),
  });
  if (response.ok) {
    const { id } = await response.json();
    if (id) return { status: 'accepted', id };
  }
  if (response.status >= 400 && response.status < 500 && ![408, 409, 429].includes(response.status))
    return { status: 'failed' };
}

export class Delivery {
  constructor(state, env) {
    this.state = state;
    this.store = state.storage;
    this.env = env;
  }
  async fetch(request) {
    // Only available to an operator with a private namespace binding. Never proxy this from the site.
    if (new URL(request.url).pathname === '/recover') {
      const record = await this.store.get('record');
      if (!record?.request || Date.now() >= record.received + 7 * day)
        return new Response(null, { status: 404 });
      if (request.method === 'DELETE') {
        await this.store.put('record', {
          reference: record.reference,
          received: record.received,
          discarded: true,
        });
        await this.store.setAlarm(record.received + 30 * day);
        return new Response();
      }
      return Response.json(
        { request: record.request, replyBy: replyBy(record.received) },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }
    if (new URL(request.url).pathname === '/event') {
      const { kind, id, status } = await request.json();
      const record = await this.store.get('record');
      if (!record || record.discarded) return new Response();
      const mail = record[kind];
      if (!mail.status) return new Response(null, { status: 503 });
      if (
        mail.id !== id ||
        mail.status === status ||
        (!['accepted', 'delivery_delayed'].includes(mail.status) && status !== 'complained')
      )
        return new Response();
      record[kind] = { id, status, alerted: mail.alerted };
      if (kind === 'inquiry' && status === 'delivered') {
        if (record.ack.status) delete record.request;
        else record.request = { email: record.request.email };
      }
      await Promise.all([this.store.put('record', record), this.store.setAlarm(Date.now() + 10)]);
      return new Response();
    }
    const { request: data, received } = await request.json();
    if (!(await this.store.get('record'))) {
      await Promise.all([
        this.store.setAlarm(Date.now() + 10),
        this.store.put('record', {
          reference: data.reference,
          request: data,
          received,
          inquiry: { attempts: 0, next: received },
          ack: { attempts: 0, next: received },
        }),
      ]);
    }
    return new Response();
  }
  alarm() {
    return this.state.blockConcurrencyWhile(() => this.process());
  }
  async process() {
    const record = await this.store.get('record');
    if (!record) return;
    const now = Date.now();
    const age = now - record.received;
    if (age >= 30 * day) return this.store.deleteAll();
    if (record.discarded) return this.store.setAlarm(record.received + 30 * day);
    if (age >= 7 * day && record.request) {
      delete record.request;
      await this.store.put('record', record);
    }
    // Leave a watchdog before network I/O, even on a worker restart.
    await this.store.setAlarm(now + 5 * minute);
    for (const kind of kinds) {
      const mail = record[kind];
      if (mail.status || (mail.next > now && age < 7 * day)) continue;
      // Provider keys expire after 24 hours. Never replay an ambiguous send beyond that window.
      if (age >= 7 * day || (mail.stopAt && now >= mail.stopAt))
        record[kind] = { status: 'unconfirmed' };
      else {
        if (!mail.stopAt) {
          mail.stopAt = now + 23 * hour;
          await this.store.put('record', record);
        }
        const result = await send(this.env, record, kind).catch(() => null);
        record[kind] = result ?? {
          stopAt: mail.stopAt,
          attempts: mail.attempts + 1,
          next: Math.min(mail.stopAt, now + Math.min(hour, minute * 2 ** mail.attempts)),
        };
      }
      record[kind].alerted = mail.alerted;
      await this.store.put('record', record);
    }
    if (record.inquiry.status === 'delivered' && record.ack.status && record.request) {
      delete record.request;
      await this.store.put('record', record);
    }
    const deadlines = [record.received + 30 * day];
    if (record.request) deadlines.push(record.received + 7 * day);
    for (const kind of kinds) {
      const mail = record[kind];
      if (mail.next) deadlines.push(mail.next);
      if (mail.status === 'delivered' || mail.alerted === 'expiring') continue;
      if (age >= 7 * day && kind === 'inquiry' && !mail.alerted) mail.status = 'expired';
      let reason = mail.status;
      if (!reason || reason === 'accepted') {
        if (age < hour) {
          deadlines.push(record.received + hour);
          reason = null;
        } else reason = 'delayed';
      }
      if (kind === 'inquiry' && record.request) {
        if (age < 6 * day) deadlines.push(record.received + 6 * day);
        else reason = 'expiring';
      }
      if (!reason || mail.alerted === reason) continue;
      const result = await globalThis
        .fetch(this.env.ALERT_URL, {
          method: 'POST',
          redirect: 'manual',
          signal: AbortSignal.timeout(3000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reference: record.reference, kind, reason }),
        })
        .catch(() => null);
      if (!result?.ok) {
        deadlines.push(now + 5 * minute);
        continue;
      }
      mail.alerted = reason;
      await this.store.put('record', record);
    }
    await this.store.setAlarm(Math.min(...deadlines));
  }
}
