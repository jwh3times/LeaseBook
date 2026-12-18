// Disposable fixture only. Each route gets a new Production process and an empty cookie jar.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { request } from "node:https";
import { join } from "node:path";
import { createInterface } from "node:readline";

const apex = "example.test";
const demo = "demo.example.test";

// Same RFC 6238 authenticator as the account-security browser journey.
function totp(secret) {
  let bits = "";
  for (const c of secret.toUpperCase()) {
    const value = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c);
    assert.ok(value >= 0);
    bits += value.toString(2).padStart(5, "0");
  }
  const key = Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const number = mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff;
  return String(number % 1000000).padStart(6, "0");
}

async function signIn(visit, email, password, secret) {
  await visit("/api/auth/me", 401);
  await visit("/api/auth/csrf", 204);
  const login = await visit("/api/auth/login", 200, { email, password });
  if (secret) {
    assert.equal(login.status, "mfa-required");
    await visit("/api/auth/me", 401);
    const result = await visit("/api/auth/mfa", 200, {
      mfaToken: login.mfaToken,
      code: totp(secret),
    });
    assert.equal(result.status, "ok");
  } else {
    assert.equal(login.status, "ok");
    assert.equal((await visit("/api/auth/me")).mfaEnrollmentRequired, true);
    await visit("/api/auth/csrf", 204);
    secret = (await visit("/api/auth/mfa/enroll", 200, {})).secret;
    await visit("/api/auth/mfa/enroll/confirm", 200, { code: totp(secret) });
  }
  return secret;
}

function browser(port, host, ca) {
  const cookies = new Map();
  return async (path, status = 200, body) => {
    const response = await new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: "127.0.0.1",
          port,
          servername: host,
          ca,
          agent: false,
          signal: AbortSignal.timeout(30000),
          path,
          method: body === undefined ? "GET" : "POST",
          headers: {
            Host: host,
            Cookie: Array.from(cookies, ([k, v]) => k + "=" + v).join("; "),
            "Content-Type": "application/json",
            "X-XSRF-TOKEN": decodeURIComponent(cookies.get("XSRF-TOKEN") ?? ""),
          },
        },
        resolve,
      );
      req.on("error", reject);
      req.end(JSON.stringify(body));
    });
    let data = "";
    for await (const chunk of response.setEncoding("utf8")) data += chunk;
    assert.equal(response.statusCode, status, host + path);
    for (const cookie of response.headers["set-cookie"] ?? []) {
      const [pair] = cookie.split(";");
      const index = pair.indexOf("=");
      cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
    if (status === 200)
      return response.headers["content-type"]?.includes("application/json")
        ? JSON.parse(data)
        : data;
  };
}

async function listeningPort(child) {
  const lines = createInterface({ input: child.stdout });
  for await (const line of lines) {
    const match = line.match(/Now listening on: https:\/\/127\.0\.0\.1:(\d+)/);
    if (match) return Number(match[1]);
  }
  throw new Error("Production host stopped before listening");
}

export async function rehearseDemo({
  dir,
  cwd,
  connection,
  email,
  password,
  demoId,
  client,
  verifyBooks,
}) {
  const cert = join(dir, "web.crt");
  const key = join(dir, "web.key");
  const store = join(dir, "statements");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=" + apex,
      "-addext",
      "subjectAltName=DNS:" + apex + ",DNS:" + demo,
      "-out",
      cert,
      "-keyout",
      key,
    ],
    { stdio: "ignore" },
  );
  const ca = readFileSync(cert);

  const owner = "01923000-0000-7000-8000-000000000a05";
  const statement = "/api/statements/" + owner;
  const period = "?year=2026&month=5&basis=cash";
  let secret;
  let artifactId;

  function probeArtifact(id) {
    assert.match(id, /^[a-f0-9-]{36}$/);
    return client(
      "ops",
      "\\set artifact_id " + id + "\n\\i /tmp/verify.sql\n",
      demoId,
    );
  }

  function storedDigest() {
    const result = probeArtifact(artifactId);
    const filename = artifactId.replaceAll("-", "") + ".pdf";
    assert.equal(result.split("\n").at(-1), filename + "|0|0|0");
    // The same staff reader must not get the only PDF for an unrelated ID.
    assert.throws(
      () => probeArtifact(randomUUID()),
      /no rows returned for \\gset/,
    );
    const pdf = readFileSync(join(store, filename));
    assert.equal(pdf.toString("ascii", 0, 5), "%PDF-");
    return createHash("sha256").update(pdf).digest("hex");
  }

  async function withHost(host, check) {
    const child = spawn("dotnet", ["LeaseBook.Web.dll"], {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        HOME: dir,
        TEMP: dir,
        TMP: dir,
        ASPNETCORE_ENVIRONMENT: "Production",
        ConnectionStrings__Default: connection,
        Jobs__Enabled: "false",
        Reporting__ArtifactDirectory: store,
        AllowedHosts: host,
        Kestrel__Endpoints__Local__Url: "https://127.0.0.1:0",
        Kestrel__Endpoints__Local__Certificate__Path: cert,
        Kestrel__Endpoints__Local__Certificate__KeyPath: key,
      },
    });
    const closed = new Promise((resolve) => child.once("close", resolve));
    const timer = setTimeout(() => child.kill("SIGKILL"), 60000);
    try {
      const port = await Promise.race([
        listeningPort(child),
        once(child, "error").then(([error]) => {
          throw error;
        }),
      ]);
      child.stdout.resume();
      return await check((name) => browser(port, name, ca));
    } finally {
      child.kill();
      await closed;
      clearTimeout(timer);
    }
  }

  async function route(host, other, setup = false) {
    return withHost(host, async (connect) => {
      const visit = connect(host);
      assert.equal((await visit("/api/health")).status, "ok");
      assert.equal(await visit("/api/health/ready"), "status: Healthy");
      await connect(other)("/api/health/ready", 400);
      secret = await signIn(visit, email, password, secret);
      const me = await visit("/api/auth/me");
      assert.equal(me.orgId, demoId);
      assert.equal(me.role, "PMAdmin");
      assert.equal(me.mfaEnabled, true);
      if (setup) {
        await visit("/api/auth/csrf", 204);
        artifactId = (await visit(statement + "/deliver" + period, 200, {}))
          .artifactId;
      }
      await visit("/api/portal/owner/statements/" + artifactId + "/pdf", 403);
      const { asOf, ...books } = await visit(statement + period);
      assert.equal(books.ownerId, owner);
      assert.equal(books.fiduciary.balanced, true);
      verifyBooks();
      return { user: me.userId, books, digest: storedDigest() };
    });
  }

  const baseline = await route(apex, demo, true);
  assert.deepEqual(await route(demo, apex), baseline);
  // Force a failed cutover. TLS succeeds but the candidate lost the demo host.
  await withHost("wrong.example.test", (connect) =>
    connect(demo)("/api/health/ready", 400),
  );
  // Restore the saved apex configuration against exactly the same database and store.
  assert.deepEqual(await route(apex, demo), baseline);
}
