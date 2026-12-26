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
async function probe(changes = {}, options = {}) {
  // An explicit `wait: undefined` leaves the probe its own default.
  const {
    trusted = true,
    scheme = "https",
    wait,
    closed = false,
  } = { wait: "2", ...options };
  const routes = new Map(Object.entries({ ...healthy, ...changes }));
  const seen = [];
  const raw = [];
  const server = createServer(
    {
      key: readFileSync(path.join(directory, "key.pem")),
      cert: readFileSync(path.join(directory, "cert.pem")),
    },
    (request, response) => {
      const route = request.method + " " + request.url;
      seen.push({ route, token: request.headers["x-xsrf-token"] });
      const answer = routes.get(route) ?? [401, ""];
      const [status, body, cookie, location] =
        typeof answer === "function"
          ? answer(seen.filter((request) => request.route === route).length)
          : answer;
      if (status === "hang") return;
      if (status === "drop") return request.socket.destroy();
      if (status === "reset") return raw.at(-1).resetAndDestroy();
      if (cookie) response.setHeader("set-cookie", cookie);
      if (location) response.setHeader("location", location);
      response.writeHead(status).end(body);
    },
  );
  // A TLS socket cannot reset its own connection.
  server.on("connection", (socket) => raw.push(socket));
  await new Promise((resolve) => server.listen(0, "localhost", resolve));
  const { port } = server.address();
  if (closed) await new Promise((resolve) => server.close(resolve));
  const env = { ...process.env, PROBE_WAIT_SECONDS: wait };
  if (wait === undefined) delete env.PROBE_WAIT_SECONDS;
  delete env.NODE_EXTRA_CA_CERTS;
  if (trusted) env.NODE_EXTRA_CA_CERTS = path.join(directory, "cert.pem");
  const result = await new Promise((resolve) =>
    execFile(
      process.execPath,
      ["scripts/production-probe.mjs", scheme + "://localhost:" + port],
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
  if (!closed) await new Promise((resolve) => server.close(resolve));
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

// The exit code is the contract with deploy-prod.sh: 1 may return to the previous
// release, 2 needs a person, 3 stops production.
test("a registration route that answers a visitor needs a person", async () => {
  for (const status of [200, 400, 422])
    for (const route of ["/api/auth/register", "/api/organizations"]) {
      const result = await probe({ ["POST " + route]: [status, "{}"] });
      assert.equal(result.status, 2, route + " " + status);
      assert.match(result.stderr, /registration may be open/);
      assert.equal(result.stdout, "");
    }
});

test("an unhealthy host is an application fault", async () => {
  for (const [change, reason] of [
    [{ "GET /": [200, "maintenance"] }, /The web app is missing/],
    [{ "GET /": [404, ""] }, /The web app is missing/],
    [
      { "GET /api/health": [200, '{"status":"down"}'] },
      /The host is unhealthy/,
    ],
    [{ "GET /api/health": [500, ""] }, /The host is unhealthy/],
    [{ "GET /api/health/ready": [503, "status: Healthy"] }, /not ready/],
    [{ "GET /api/health/ready": [200, "status: Degraded"] }, /not ready/],
    [{ "GET /api/auth/csrf": [204, ""] }, /Missing antiforgery token/],
    [{ "GET /api/auth/csrf": [503, ""] }, /Missing antiforgery token/],
    [
      { "GET /api/auth/csrf": [500, "", "XSRF-TOKEN=a; path=/"] },
      /Missing antiforgery token/,
    ],
    // Without a token, the antiforgery check refuses the request by itself.
    [
      {
        "GET /api/auth/csrf": [204, ""],
        "POST /api/auth/register": [400, ""],
      },
      /Missing antiforgery token/,
    ],
    [{ "GET /api/directory/tenants": [500, ""] }, /tenants returned 500/],
    [{ "GET /api/auth/me": ["drop"] }, /auth\/me did not answer/],
    [{ "GET /api/auth/me": ["reset"] }, /auth\/me did not answer/],
    [{ "POST /api/organizations": [503, ""] }, /organizations returned 503/],
  ]) {
    const result = await probe(change);
    assert.equal(result.status, 1, JSON.stringify(change) + result.stderr);
    assert.match(result.stderr, reason);
    assert.equal(result.stdout, "");
  }
});

test("one failed request does not make a healthy host a fault", async () => {
  for (const [route, failure, answer] of [
    ["GET /api/auth/me", ["drop"], [401, ""]],
    ["GET /", [502, ""], healthy["GET /"]],
    ["GET /api/health/ready", [503, ""], healthy["GET /api/health/ready"]],
  ]) {
    const result = await probe({
      [route]: (nth) => (nth === 1 ? failure : answer),
    });
    assert.equal(result.status, 0, result.stderr);
    // What passed is not reported as a problem.
    assert.equal(result.stderr, "");
  }
});

// deploy-prod.sh sets no wait, so production always relies on the default.
test("one failed request is retried without a configured wait", async () => {
  const result = await probe(
    { "GET /": (nth) => (nth === 1 ? [502, ""] : healthy["GET /"]) },
    { wait: undefined },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.seen.filter(({ route }) => route === "GET /").length, 2);
});

test("a registration route that does not exist counts as closed", async () => {
  for (const status of [404, 405]) {
    const result = await probe({ "POST /api/auth/register": [status, ""] });
    assert.equal(result.status, 0, status + result.stderr);
  }
});

test("a breach seen once is never retried away", async () => {
  const once = await probe({
    "GET /": [500, ""],
    "GET /api/directory/tenants": (nth) =>
      nth === 1 ? [200, "[]"] : [401, ""],
  });
  assert.equal(once.status, 3, once.stderr);
  const suspected = await probe({
    "GET /": [500, ""],
    "POST /api/auth/signup": (nth) => (nth === 1 ? [200, "{}"] : [401, ""]),
  });
  assert.equal(suspected.status, 2, suspected.stderr);
});

test("a host that is down or hangs is an application fault", async () => {
  const [down, hung] = await Promise.all([
    probe({}, { closed: true }),
    probe({ "GET /api/auth/me": ["hang"] }),
  ]);
  assert.equal(down.status, 1, down.stderr);
  assert.match(down.stderr, /not ready/);
  assert.equal(hung.status, 1, hung.stderr);
  assert.match(hung.stderr, /auth\/me did not answer/);
});

test("a private read answered to a visitor is a confirmed exposure", async () => {
  for (const [route, status, body] of [
    ["GET /api/auth/me", 200, "{}"],
    ["GET /api/directory/tenants", 200, "[]"],
    // Any success is an answer, whatever its code.
    ["GET /api/directory/tenants", 204, ""],
    ["GET /api/directory/tenants", 206, "["],
  ]) {
    const result = await probe({ [route]: [status, body] });
    assert.equal(result.status, 3, status + result.stderr);
    assert.match(result.stderr, /answered a visitor/);
    assert.equal(result.stdout, "");
  }
});

test("an unexplained answer from a private route needs a person", async () => {
  for (const status of [302, 400, 403, 404]) {
    const result = await probe({
      "GET /api/directory/tenants": [status, "", "a=b"],
    });
    assert.equal(result.status, 2, status + result.stderr);
  }
  // Sent elsewhere is not the same as being shown the records.
  const moved = await probe({
    "GET /api/directory/tenants": [302, "", "a=b", "/"],
  });
  assert.equal(moved.status, 2, moved.stderr);
});

test("an exposure is never hidden by an unhealthy host", async () => {
  const exposed = { "GET /api/directory/tenants": [200, "[]"] };
  for (const fault of [
    { "GET /api/health/ready": [503, ""] },
    { "GET /api/health": [500, ""] },
    { "GET /": [500, ""] },
    { "GET /api/auth/csrf": [500, ""] },
    { "GET /api/auth/me": [403, ""] },
    { "POST /api/organizations": [200, "{}"] },
  ]) {
    const result = await probe({ ...exposed, ...fault });
    assert.equal(result.status, 3, JSON.stringify(fault) + result.stderr);
  }
  const suspected = await probe({
    "GET /api/health/ready": [503, ""],
    "POST /api/auth/signup": [200, "{}"],
  });
  assert.equal(suspected.status, 2, suspected.stderr);
});

test("an untrusted certificate or plain HTTP origin is never accepted", async () => {
  const untrusted = await probe({}, { trusted: false });
  assert.equal(untrusted.status, 2, untrusted.stderr);
  assert.deepEqual(untrusted.seen, []);
  const plain = await probe({}, { scheme: "http" });
  assert.equal(plain.status, 2);
  assert.match(plain.stderr, /HTTPS origin required/);
});
