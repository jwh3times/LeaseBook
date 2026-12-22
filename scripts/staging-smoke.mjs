import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

// Only the private Docker network resolves this alias. Never accept a remote URL.
assert.ok(
  existsSync("/.dockerenv") && process.env.NODE_EXTRA_CA_CERTS === "/cert.pem",
  "Run via staging-rehearsal.mjs",
);
const origin = "https://stage.test:8443";
async function request(path, options = {}) {
  return fetch(origin + (path === "/" ? path : "/api/" + path), {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
}
for (let i = 0; i < 60; i++) {
  try {
    const response = await request("health/ready");
    if (response.ok && (await response.text()) === "status: Healthy") break;
  } catch (error) {
    if (error.cause?.code !== "ECONNREFUSED") throw error;
  }
  if (i === 59) throw new Error("Readiness timeout");
  await delay(1000);
}
const health = await request("health");
assert.equal(health.status, 200);
assert.equal(health.headers.has("server"), false);
assert.equal((await health.json()).status, "ok");
const home = await request("/");
assert.equal(home.status, 200);
assert.match(home.headers.get("content-type"), /^text\/html/);
assert.match(await home.text(), /<div id="root">/);
const checks = ["https", "ready"];

async function login(email, password, orgId) {
  const cookies = new Map();
  async function api(path, body, status = 200) {
    const headers = {
      cookie: Array.from(cookies, ([key, value]) => key + "=" + value).join(
        "; ",
      ),
    };
    const options = { headers };
    if (body !== undefined) {
      options.method = "POST";
      headers["X-XSRF-TOKEN"] = decodeURIComponent(cookies.get("XSRF-TOKEN"));
      if (body !== null) {
        headers["content-type"] = "application/json";
        options.body = JSON.stringify(body);
      }
    }
    const res = await request(path, options);
    assert.equal(res.status, status, path + " returned " + res.status);
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(";")[0];
      const i = pair.indexOf("=");
      cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return res;
  }
  await api("auth/csrf", undefined, 204);
  await api("auth/login", { email, password });
  const me = await (await api("auth/me")).json();
  assert.equal(me.orgId, orgId);
  assert.equal(me.email, email);
  await api("auth/csrf", undefined, 204);
  return api;
}

const demo = await login(
  "renee.calloway@tarheelpg.test",
  "Tarheel-Trust-2026!",
  "01923000-0000-7000-8000-0000000d3110",
);
const owner = await login(
  "owner-a@portal.test",
  "Portal-Fixture-2026!",
  "01923000-0000-7000-8000-000000904001",
);
const cutover = await login(
  "admin@cutover.test",
  "Cutover-Trust-2026!",
  "01923000-0000-7000-8000-0000000c7700",
);
checks.push("sign-in");
const tenantId = "01923000-0000-7000-8000-000000000c01";
const directory = "directory/tenants/" + tenantId;
await demo(directory);
await owner("directory/tenants", undefined, 403);
checks.push("permissions");
await cutover(directory, undefined, 404);
checks.push("isolation");

const ledger = "accounting/tenants/" + tenantId;
const { entryId } = await (
  await demo(ledger + "/charges", {
    tenantId,
    amount: "1.00",
    date: "2026-06-10",
    kind: "rent",
    description: "Synthetic rehearsal",
    sourceRef: crypto.randomUUID(),
  })
).json();
assert.ok(entryId);
const { rows } = await (await demo(ledger + "/ledger")).json();
assert.ok(
  rows.some(
    (row) => row.entryId === entryId && /^1(?:\.00?)?$/.test(row.charge),
  ),
);
checks.push("posting");

// PortalSeeder issued this PDF in a different container. The serving
// revision must be able to read the original through the owner grant.
const statements = "portal/owner/statements";
const issued = await (await owner(statements)).json();
assert.deepEqual(issued.statements.map((s) => s.scope).sort(), [
  "1 Fixture Lane",
  "All properties",
]);
const statement = issued.statements.find((s) => s.scope === "1 Fixture Lane");
assert.equal(statement.periodYear, 2026);
assert.equal(statement.periodMonth, 9);
const pdf = await owner(statements + "/" + statement.id + "/pdf");
assert.match(pdf.headers.get("content-type"), /^application\/pdf/);
const bytes = Buffer.from(await pdf.arrayBuffer());
assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
assert.ok(bytes.subarray(-1024).includes("%%EOF"));
checks.push("statement");

// Follow the cutover fixture through a rejected sign-off and correction.
const status = async () => (await cutover("onboarding/status")).json();
assert.equal((await status()).hasJournalData, false);
const cutoverDate = "2026-03-31";
async function upload(kind, { balances = false, corrected = false } = {}) {
  const filename = kind + (corrected ? "_corrected" : "") + ".csv";
  const path =
    "onboarding/import" +
    (balances ? "-balances" : "") +
    "/" +
    kind +
    (corrected ? "/supersede" : "");
  const result = await (
    await cutover(path, {
      filename,
      csvContent: readFileSync("/fixtures/" + filename, "utf8"),
      mappingProfile: null,
      ...(balances ? { cutoverDate } : {}),
    })
  ).json();
  assert.equal(result.errorCount, 0, kind);
  assert.ok(result.rowCount > 0);
}
for (const kind of ["owners", "properties", "units", "tenants_leases"])
  await upload(kind);
for (const kind of [
  "owner_balances",
  "deposit_liabilities",
  "bank_balances",
  "held_pm_fees",
])
  await upload(kind, { balances: true });
async function signOff(tied) {
  const verification = "onboarding/verification";
  const report = await (
    await cutover(verification, {
      cutoverDate,
      ownerEquityTotal: "8500",
      depositLiabilityTotal: "4500",
      heldPmFeesTotal: "200",
      bankBookBalances: [
        {
          bankAccountId: "01923000-0000-7000-8000-0000c7ba0001",
          expectedBook: "8700",
          accountCode: null,
        },
        {
          bankAccountId: "01923000-0000-7000-8000-0000c7ba0002",
          expectedBook: "4500",
          accountCode: null,
        },
      ],
    })
  ).json();
  assert.equal(report.isTied, tied);
  await cutover(
    verification + "/" + report.verificationId + "/signoff",
    null,
    tied ? 200 : 409,
  );
  assert.equal((await status()).signedOff, tied);
}
await signOff(false);
await upload("owner_balances", { balances: true, corrected: true });
await signOff(true);
checks.push("onboarding");
console.log(JSON.stringify(checks));
