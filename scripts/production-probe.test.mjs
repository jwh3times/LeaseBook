import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import path from "node:path";
import test, { after, before } from "node:test";
import { certificate } from "./staging-docker.mjs";

let directory;
before(() => {
  directory = certificate("localhost");
});
after(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
});

const healthy = {
  "GET /api/health/ready": [200, "status: Healthy"],
  "GET /api/health": [200, '{"status":"ok"}'],
  "GET /": [200, '<div id="root"></div>'],
  "GET /api/auth/csrf": [204, "", "XSRF-TOKEN=a%2Bb; path=/"],
};

// Runs the real probe against a local HTTPS host. Unlisted routes answer 401,
// as the application's deny-by-default policy does.
async function probe(changes = {}, { trusted = true, scheme = "https" } = {}) {
  const routes = { ...healthy, ...changes };
  const seen = [];
  const server = createServer(
    {
      key: readFileSync(path.join(directory, "key.pem")),
      cert: readFileSync(path.join(directory, "cert.pem")),
    },
    (request, response) => {
      const route = request.method + " " + request.url;
      seen.push({ route, token: request.headers["x-xsrf-token"] });
      const [status, body, cookie] = routes[route] ?? [401, ""];
      if (cookie) response.setHeader("set-cookie", cookie);
      response.writeHead(status).end(body);
    },
  );
  await new Promise((resolve) => server.listen(0, "localhost", resolve));
  const env = { ...process.env };
  delete env.NODE_EXTRA_CA_CERTS;
  if (trusted) env.NODE_EXTRA_CA_CERTS = path.join(directory, "cert.pem");
  const result = await new Promise((resolve) =>
    execFile(
      process.execPath,
      [
        "scripts/production-probe.mjs",
        scheme + "://localhost:" + server.address().port,
      ],
      {
        cwd: path.resolve(import.meta.dirname, ".."),
        encoding: "utf8",
        env,
        timeout: 60000,
      },
      (error, stdout, stderr) =>
        resolve({ status: error ? error.code : 0, stdout, stderr }),
    ),
  );
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  return { ...result, seen };
}

test("a healthy, closed host passes and is only ever read or refused", async () => {
  const result = await probe();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [
    "https",
    "ready",
    "access",
    "registration",
  ]);
  const posts = result.seen.filter(({ route }) => route.startsWith("POST"));
  assert.deepEqual(
    posts.map(({ route }) => route),
    [
      "POST /api/auth/register",
      "POST /api/auth/signup",
      "POST /api/organizations",
    ],
  );
  // Without a token the antiforgery check would refuse even an open route.
  assert.ok(posts.every(({ token }) => token === "a+b"));
});

test("a registration route that answers a visitor fails the release", async () => {
  for (const status of [200, 400, 422])
    for (const route of ["/api/auth/register", "/api/organizations"]) {
      const result = await probe({ ["POST " + route]: [status, "{}"] });
      assert.equal(result.status, 1, route + " " + status);
      assert.match(result.stderr, /registration may be open/);
      assert.equal(result.stdout, "");
    }
});

test("an exposed private read, wrong page or unhealthy host fails the release", async () => {
  for (const [change, reason] of [
    [{ "GET /api/auth/me": [200, "{}"] }, /auth\/me must be private/],
    [
      { "GET /api/directory/tenants": [200, "[]"] },
      /directory\/tenants must be private/,
    ],
    [{ "GET /": [200, "maintenance"] }, /The web app is missing/],
    [
      { "GET /api/health": [200, '{"status":"down"}'] },
      /The host is unhealthy/,
    ],
    [{ "GET /api/auth/csrf": [204, ""] }, /Missing antiforgery token/],
  ]) {
    const result = await probe(change);
    assert.equal(result.status, 1, JSON.stringify(change));
    assert.match(result.stderr, reason);
    assert.equal(result.stdout, "");
  }
});

test("an untrusted certificate or plain HTTP origin is never accepted", async () => {
  const untrusted = await probe({}, { trusted: false });
  assert.equal(untrusted.status, 1);
  assert.deepEqual(untrusted.seen, []);
  const plain = await probe({}, { scheme: "http" });
  assert.equal(plain.status, 1);
  assert.match(plain.stderr, /HTTPS origin required/);
});
