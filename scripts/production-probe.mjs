import { setTimeout as delay } from "node:timers/promises";

// Safe against customer books: reads public endpoints and sends only requests
// that must be refused. It never signs in.
//
// The exit code tells deploy-prod.sh what may follow, and the worst finding wins:
// 1 the application is unhealthy, 2 unexplained, so a person must look,
// 3 a private read answered a visitor. A crash of this script exits 1 by itself,
// so everything it runs is inside the handler at the bottom.
const unhealthy = 1;
const unexplained = 2;
const exposed = 3;
let findings = [];
function report(severity, message) {
  findings.push({ severity, message });
}
const worst = () => Math.max(0, ...findings.map(({ severity }) => severity));

// Only these mean that nothing answered. A bad certificate or an unknown name
// says nothing about the application.
const silent = [
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
];

let origin;
async function request(path, options = {}) {
  try {
    const response = await fetch(new URL(path, origin), {
      ...options,
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    return {
      status: response.status,
      headers: response.headers,
      body: await response.text(),
    };
  } catch (error) {
    if (error.name === "TimeoutError" || silent.includes(error.cause?.code))
      return { status: 0, body: "" };
    throw error;
  }
}
const describe = ({ status }) =>
  status === 0 ? " did not answer" : " returned " + status;

// Readiness includes the application's own database connection.
async function ready() {
  const { status, body } = await request("/api/health/ready");
  if (status !== 200 || body !== "status: Healthy")
    report(unhealthy, "The host is not ready");
}

async function healthy() {
  const health = await request("/api/health");
  if (health.status !== 200 || !/"status":\s*"ok"/.test(health.body))
    report(unhealthy, "The host is unhealthy");
  const home = await request("/");
  if (home.status !== 200 || !home.body.includes('<div id="root">'))
    report(unhealthy, "The web app is missing");
}

async function access() {
  for (const path of ["/api/auth/me", "/api/directory/tenants"]) {
    const response = await request(path);
    if (response.status >= 200 && response.status < 300)
      report(exposed, path + " must be private but answered a visitor");
    else if (response.status !== 401)
      report(
        response.status === 0 || response.status >= 500
          ? unhealthy
          : unexplained,
        path + describe(response),
      );
  }
}

// AuthorizationMatrixTests fails CI on any new anonymous route. When one lets a
// visitor register, add it here.
// A valid antiforgery token gets past that check, so the refusal below is the
// host's: 401 for a route an anonymous visitor cannot use or that does not exist.
// Without a token the requests still go out: an open route may not need one.
async function registration() {
  const csrf = await request("/api/auth/csrf");
  const cookies = (csrf.headers?.getSetCookie() ?? []).map(
    (cookie) => cookie.split(";")[0],
  );
  const token = cookies.find((c) => c.startsWith("XSRF-TOKEN="))?.slice(11);
  if (csrf.status !== 204 || !token)
    report(unhealthy, "Missing antiforgery token");
  for (const path of [
    "/api/auth/register",
    "/api/auth/signup",
    "/api/organizations",
  ]) {
    const response = await request(path, {
      method: "POST",
      headers: {
        cookie: cookies.join("; "),
        "X-XSRF-TOKEN": decodeURIComponent(token ?? ""),
        "content-type": "application/json",
      },
      body: "{}",
    });
    if ([401, 404, 405].includes(response.status)) continue;
    if (response.status === 0 || response.status >= 500)
      report(unhealthy, path + describe(response));
    // Without a token the refusal is the antiforgery check's own.
    else if (token || response.status !== 400)
      report(
        unexplained,
        path + describe(response) + ", so registration may be open",
      );
  }
}

// One dropped request is not a broken application, so only a fault that lasts the
// whole wait counts. Anything worse is reported the first time it is seen.
const deadline =
  Date.now() + Number(process.env.PROBE_WAIT_SECONDS ?? 60) * 1000;
try {
  origin = new URL(process.argv[2]);
  if (origin.protocol !== "https:") throw new Error("HTTPS origin required");
  for (;;) {
    findings = [];
    await ready();
    await healthy();
    // Always checked: an unhealthy host can still be an exposed one.
    await access();
    await registration();
    const left = deadline - Date.now();
    if (worst() !== unhealthy || left <= 0) break;
    await delay(Math.min(5000, left));
  }
  if (worst() === 0)
    console.log(JSON.stringify(["https", "ready", "access", "registration"]));
} catch (error) {
  report(unexplained, error.cause?.message ?? error.message);
}
for (const { message } of findings) console.error(message);
process.exitCode = worst();
