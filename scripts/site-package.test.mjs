import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as site from "./site-package.mjs";

const revision = "abc12345".repeat(5);
const built = Date.parse("2026-12-15T13:15:00Z");
const page = "<p>Tested website</p>";
const worker = "export default 'served by this Worker';";
const image = Buffer.from([0, 255, 42]);
const digest = (data) => createHash("sha256").update(data).digest("hex");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "website-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "source");
  mkdirSync(join(source, "dist/screens"), { recursive: true });
  writeFileSync(join(source, "dist/index.html"), page);
  writeFileSync(join(source, "dist/screens/demo.png"), image);
  writeFileSync(join(source, "worker.mjs"), worker);
  writeFileSync(join(source, "delivery.mjs"), "export const send = false;");
  writeFileSync(join(source, ".dev.vars"), "SECRET=local-only");
  writeFileSync(join(source, "wrangler.json"), "{}");
  return { root, source, file: join(root, "candidate.json") };
}

test("review consumes the rehearsed Worker and binary assets without source or rebuild", (t) => {
  const { root, source, file } = fixture(t);
  let rehearsed = false;
  const id = site.pack(source, file, revision, built, (copy) => {
    assert.notEqual(copy, source);
    assert.equal(readFileSync(join(copy, "dist/index.html"), "utf8"), page);
    assert.equal(readFileSync(join(copy, "worker.mjs"), "utf8"), worker);
    rehearsed = true;
    return { worker: "passed", browser: "passed" };
  });
  assert.equal(rehearsed, true);
  rmSync(source, { recursive: true });
  const bytes = readFileSync(file);
  assert.equal(digest(bytes), id);
  const out = join(root, "review");
  const record = site.unpack(file, id, out, built);
  assert.equal(record.revision, revision);
  assert.equal(record.builtAt, "2026-12-15T13:15:00.000Z");
  assert.deepEqual(record.tests, { worker: "passed", browser: "passed" });
  assert.equal(readFileSync(join(out, "dist/index.html"), "utf8"), page);
  assert.deepEqual(readFileSync(join(out, "dist/screens/demo.png")), image);
  assert.equal(readFileSync(join(out, "worker.mjs"), "utf8"), worker);
  assert.equal(
    readFileSync(join(out, "delivery.mjs"), "utf8"),
    "export const send = false;",
  );
  assert.equal(existsSync(join(out, ".dev.vars")), false);
  assert.equal(existsSync(join(out, "wrangler.json")), false);
});

function passed() {
  return { worker: "passed", browser: "passed" };
}

function candidate(t) {
  const paths = fixture(t);
  const id = site.pack(paths.source, paths.file, revision, built, passed);
  return { ...paths, id };
}

test("verification rejects substituted content and incomplete or mismatched test evidence", (t) => {
  const { root, file, id } = candidate(t);
  const original = readFileSync(file);
  const out = join(root, "review");
  assert.throws(() => site.unpack(file, "0".repeat(64), out, built), /package/);
  for (const change of [
    (p) => delete p.tests,
    (p) => (p.tests.browser = "failed"),
    (p) => delete p.tests.worker,
    (p) => (p.revision = "b".repeat(40)),
    (p) => (p.builtAt = "2026-12-16T13:15:00.000Z"),
    (p) => delete p.files["delivery.mjs"],
    (p) => delete p.files["dist/screens/demo.png"],
    (p) =>
      (p.files["dist/index.html"] = Buffer.from("other").toString("base64")),
    (p) => (p.files["worker.mjs"] = p.files["delivery.mjs"]),
    (p) => (p.files["../unexpected"] = "YQ=="),
  ]) {
    const altered = JSON.parse(original);
    change(altered);
    const bytes = JSON.stringify(altered);
    writeFileSync(file, bytes);
    // Even if someone recomputes the outer checksum, the rehearsal must match.
    assert.throws(
      () => site.unpack(file, digest(bytes), out, built),
      /evidence/,
      change.toString(),
    );
    assert.equal(existsSync(out), false);
  }
});

test("only deployable files reach rehearsal and a failed rehearsal leaves no package", (t) => {
  const { source, file } = fixture(t);
  const local = join(source, "dist/.env");
  writeFileSync(local, "SECRET=local-only");
  assert.throws(() => site.pack(source, file, revision, built, passed), /file/);
  rmSync(local);
  assert.throws(() => site.pack(source, file, "", built, passed), /revision/);
  assert.throws(
    () =>
      site.pack(source, file, revision, built, () => ({ worker: "passed" })),
    /evidence/,
  );
  assert.throws(
    () =>
      site.pack(source, file, revision, built, () => {
        throw new Error("browser failed");
      }),
    /browser failed/,
  );
  assert.throws(
    () =>
      site.pack(source, file, revision, built, (copy) => {
        writeFileSync(join(copy, "worker.mjs"), "replacement");
        return passed();
      }),
    /changed/,
  );
  rmSync(join(source, "dist/index.html"));
  assert.throws(() => site.pack(source, file, revision, built, passed), /file/);
  assert.equal(existsSync(file), false);
});

const expires = Date.parse("2027-01-14T13:15:00Z");

test("eligibility ends exactly thirty days from build", (t) => {
  const { root, file, id } = candidate(t);
  site.unpack(file, id, join(root, "fresh"), expires - 1);
  for (const now of [expires, expires + 1, built - 1, NaN]) {
    assert.throws(
      () => site.unpack(file, id, join(root, "expired"), now),
      /eligible/,
    );
  }
});

test("an expired deployment restores its own bytes and settings without renewing eligibility", (t) => {
  const { root, file, id } = candidate(t);
  const archive = join(root, "deployed.json");
  const config = {
    compatibilityDate: "2026-06-01",
    contact: "email-only",
    workerFirst: true,
  };
  assert.throws(
    () => site.retain(file, id, config, archive, expires),
    /eligible/,
  );
  assert.throws(
    () =>
      site.retain(file, id, { ...config, contact: "enabled" }, archive, built),
    /configuration/,
  );
  for (const compatibilityDate of ["missing", "2026-02-29", ["2026-06-01"]]) {
    assert.throws(
      () =>
        site.retain(file, id, { ...config, compatibilityDate }, archive, built),
      /configuration/,
    );
  }
  assert.throws(
    () => site.retain(file, id, { ...config, SECRET: "local" }, archive, built),
    /configuration/,
  );
  const pin = site.retain(file, id, config, archive, built);
  assert.throws(
    () =>
      site.retain(file, id, { ...config, contact: "closed" }, archive, built),
    /EEXIST/,
  );
  assert.throws(
    () => site.unpack(archive, pin, join(root, "new"), expires),
    /evidence/,
  );
  assert.throws(
    () => site.unpack(file, id, join(root, "new"), expires),
    /eligible/,
  );
  rmSync(file);
  t.mock.method(Date, "now", () => expires + 86400000);
  const out = join(root, "rollback");
  const recovered = site.recover(archive, pin, out);
  assert.deepEqual(recovered.configuration, config);
  assert.equal(recovered.id, id);
  assert.equal(readFileSync(join(out, "worker.mjs"), "utf8"), worker);
  assert.deepEqual(readFileSync(join(out, "dist/screens/demo.png")), image);
  const altered = JSON.parse(readFileSync(archive));
  altered.configuration.contact = "closed";
  writeFileSync(archive, JSON.stringify(altered));
  assert.throws(
    () => site.recover(archive, pin, join(root, "wrong")),
    /package/,
  );
});

test("the offline CLI requires the separately recorded digest before extracting files", (t) => {
  const { file, root, id } = candidate(t);
  const out = join(root, "offline");
  const run = (...args) =>
    execFileSync(
      process.execPath,
      [join(import.meta.dirname, "site-package.mjs"), ...args],
      { cwd: root, encoding: "utf8", stdio: "pipe" },
    );
  assert.throws(() => run("verify", file, out), /Usage/);
  assert.throws(() => run("verify", file, "incorrect", out), {
    stderr: /Error: Unexpected website package/,
  });
  assert.equal(existsSync(out), false);
  const fresh = join(root, "fresh.json");
  const pin = site.pack(
    join(root, "source"),
    fresh,
    revision,
    Date.now(),
    passed,
  );
  assert.notEqual(pin, id);
  assert.equal(JSON.parse(run("verify", fresh, pin, out)).revision, revision);
  assert.equal(readFileSync(join(out, "dist/index.html"), "utf8"), page);
});
