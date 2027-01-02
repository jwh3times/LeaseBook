import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { spawnPlaywright } from "./playwright-cli.mjs";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const modules = ["worker.mjs", "delivery.mjs"];

function save(path, data) {
  const bytes = JSON.stringify(data);
  writeFileSync(path, bytes, { flag: "wx" });
  return digest(bytes);
}

function snapshot(source) {
  const files = {};
  function add(name) {
    if (!lstatSync(join(source, name)).isFile())
      throw new Error("Expected regular website file");
    files[name] = readFileSync(join(source, name)).toString("base64");
  }
  function assets(dir) {
    for (const entry of readdirSync(join(source, dir), {
      withFileTypes: true,
    })) {
      const name = dir + "/" + entry.name;
      if (entry.isDirectory()) assets(name);
      else add(name);
    }
  }
  modules.forEach(add);
  assets("dist");
  return files;
}

const required = [...modules, "dist/index.html"];
const asset =
  /^dist\/(mark\.png|screens\/[\w-]+\.png|assets\/[\w-]+\.(js|css|woff2?))$/;

function materialize(files, out) {
  if (
    required.some((name) => !files[name]) ||
    Object.keys(files).some(
      (name) => !required.includes(name) && !asset.test(name),
    )
  )
    throw new Error("Invalid website files");
  mkdirSync(out);
  for (const [name, data] of Object.entries(files)) {
    const path = join(out, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(data, "base64"), { flag: "wx" });
  }
}

function evidence({ revision, builtAt, files }) {
  return digest(JSON.stringify({ revision, builtAt, files }));
}

export function pack(source, file, revision, built, rehearse) {
  if (!/^[0-9a-f]{40}$/.test(revision))
    throw new Error("Expected a source revision");
  const files = snapshot(source);
  const scratch = mkdtempSync(join(dirname(source), "rehearsal-"));
  try {
    const copy = join(scratch, "site");
    materialize(files, copy);
    const tests = rehearse(copy);
    if (!isDeepStrictEqual(snapshot(copy), files))
      throw new Error("Website changed during rehearsal");
    const candidate = {
      revision,
      builtAt: new Date(built).toISOString(),
      files,
    };
    return save(
      file,
      verified({ ...candidate, tested: evidence(candidate), tests }),
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function readPinned(file, id) {
  const bytes = readFileSync(file);
  if (digest(bytes) !== id) throw new Error("Unexpected website package");
  return JSON.parse(bytes);
}

function verified(candidate) {
  if (
    !isDeepStrictEqual(candidate.tests, {
      worker: "passed",
      browser: "passed",
    }) ||
    candidate.tested !== evidence(candidate)
  )
    throw new Error("Invalid website test evidence");
  return candidate;
}

function eligible(file, id, now) {
  const candidate = verified(readPinned(file, id));
  const age = now - Date.parse(candidate.builtAt);
  if (!(age >= 0 && age < 30 * 86400000))
    throw new Error(
      "Website is no longer eligible. Rebuild, retest, review and approve again.",
    );
  return candidate;
}

export function unpack(file, id, out, now = Date.now()) {
  const { files, ...record } = eligible(file, id, now);
  materialize(files, out);
  return record;
}

// Only the public runtime settings belong in a recovery record. Bindings
// containing credentials are managed independently by the operator.
export function retain(file, id, configuration, archive, now = Date.now()) {
  const candidate = eligible(file, id, now);
  const { contact, compatibilityDate } = configuration;
  if (
    !["closed", "email-only"].includes(contact) ||
    typeof compatibilityDate !== "string" ||
    new Date(compatibilityDate).toJSON()?.slice(0, 10) !== compatibilityDate ||
    !isDeepStrictEqual(configuration, {
      contact,
      compatibilityDate,
      workerFirst: true,
    })
  )
    throw new Error("Invalid website configuration");
  return save(archive, { candidate, configuration });
}

export function recover(archive, pin, out) {
  const { candidate, configuration } = readPinned(archive, pin);
  materialize(verified(candidate).files, out);
  return { id: digest(JSON.stringify(candidate)), configuration };
}

function build(file) {
  const root = dirname(import.meta.dirname);
  const web = join(root, "web");
  const git = (...args) => execFileSync("git", args, { cwd: root });
  const revision = git("rev-parse", "HEAD").toString().trim();
  // Read inputs from the named commit. Never copy a developer's public
  // directory, local Vite settings or the output of a previous build.
  function stage(dir, paths) {
    for (const path of paths) {
      const target = join(dir, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, git("show", revision + ":web/" + path), {
        flag: "wx",
      });
    }
  }
  const scratch = mkdtempSync(join(web, "site-build-"));
  try {
    const images = git(
      "ls-tree",
      "-r",
      "--name-only",
      revision,
      "--",
      "web/site/public",
    )
      .toString()
      .trim()
      .split("\n")
      .map((path) => path.slice("web/".length));
    stage(scratch, [
      "package.json",
      "src/design/tokens.css",
      "site/site.css",
      "site/index.html",
      "site/contact.ts",
      ...modules.map((name) => "site/" + name),
      ...images,
    ]);
    const built = Date.now();
    execFileSync(
      process.execPath,
      [join(web, "node_modules/vite/bin/vite.js"), "build", "site"],
      { cwd: scratch, stdio: "inherit" },
    );
    const id = pack(join(scratch, "site"), file, revision, built, (copy) => {
      const cwd = dirname(copy);
      stage(cwd, [
        "package.json",
        "site/cutover.test.mjs",
        "site/fixtures/edge.ts",
        "site/fixtures/inbox.mjs",
        "site/intake.test.mjs",
        "site/mailbox-review.mjs",
        "site/playwright.config.ts",
        "site/preflight.mjs",
        "site/preflight.test.mjs",
        "site/preview.spec.ts",
      ]);
      const options = { cwd, stdio: "inherit" };
      execFileSync(
        process.execPath,
        [
          "--test",
          "site/intake.test.mjs",
          "site/cutover.test.mjs",
          "site/preflight.test.mjs",
        ],
        options,
      );
      const result = spawnPlaywright(
        ["test", "--config", "site/playwright.config.ts"],
        options,
      );
      if (result.status !== 0)
        throw result.error ?? new Error("Website browser checks failed");
      return { worker: "passed", browser: "passed" };
    });
    return { id, revision, builtAt: new Date(built).toISOString() };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function main([action, file, id, path, archive, ...extra]) {
  if (action === "build" && file && !id) return build(file);
  if (action === "verify" && path && !archive) return unpack(file, id, path);
  if (action === "retain" && archive && !extra.length)
    return { pin: retain(file, id, JSON.parse(readFileSync(path)), archive) };
  if (action === "recover" && path && !archive) return recover(file, id, path);
  throw new Error(
    "Usage: build FILE | verify FILE ID DIR | retain FILE ID CONFIG ARCHIVE | recover ARCHIVE PIN DIR",
  );
}

if (import.meta.main) console.log(JSON.stringify(main(process.argv.slice(2))));
