import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// Safe against customer books: reads public endpoints and sends only requests
// that must be refused. It never signs in.
const origin = new URL(process.argv[2]);
assert.equal(origin.protocol, "https:", "HTTPS origin required");

const request = (path, options = {}) =>
  fetch(new URL(path, origin), {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });

// Readiness includes the application's own database connection.
for (let i = 0; ; i++) {
  try {
    const response = await request("/api/health/ready");
    if (response.ok && (await response.text()) === "status: Healthy") break;
  } catch (error) {
    // Never retry past a certificate failure.
    if (error.cause?.code !== "ECONNREFUSED") throw error;
  }
  if (i === 59) throw new Error("Readiness timeout");
  await delay(1000);
}

const health = await request("/api/health");
assert.equal(health.status, 200);
assert.equal((await health.json()).status, "ok", "The host is unhealthy");
const home = await request("/");
assert.equal(home.status, 200);
assert.match(await home.text(), /<div id="root">/, "The web app is missing");

for (const path of ["/api/auth/me", "/api/directory/tenants"])
  assert.equal((await request(path)).status, 401, path + " must be private");

// AuthorizationMatrixTests fails CI on any new anonymous route. When one lets a
// visitor register, add it here.
// A valid antiforgery token gets past that check, so the refusal below is the
// host's: 401 for a route an anonymous visitor cannot use or that does not exist.
const csrf = await request("/api/auth/csrf");
assert.equal(csrf.status, 204);
const cookies = csrf.headers.getSetCookie().map((c) => c.split(";")[0]);
const token = cookies.find((c) => c.startsWith("XSRF-TOKEN="))?.slice(11);
assert.ok(token, "Missing antiforgery token");
for (const path of [
  "/api/auth/register",
  "/api/auth/signup",
  "/api/organizations",
]) {
  const response = await request(path, {
    method: "POST",
    headers: {
      cookie: cookies.join("; "),
      "X-XSRF-TOKEN": decodeURIComponent(token),
      "content-type": "application/json",
    },
    body: "{}",
  });
  assert.ok(
    [401, 404, 405].includes(response.status),
    path + " returned " + response.status + ", so registration may be open",
  );
}

console.log(JSON.stringify(["https", "ready", "access", "registration"]));
