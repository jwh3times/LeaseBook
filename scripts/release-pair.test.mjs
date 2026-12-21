import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const bash =
  process.platform === "win32"
    ? path.join(process.env.ProgramFiles, "Git", "bin", "bash.exe")
    : "bash";
const jobs = [
  "backend",
  "web",
  "schema-drift",
  "migration-check",
  "load-fixture",
  "e2e",
  "e2e-stand-in",
  "secret-scan",
  "bicep",
  "dbadmin",
  "container",
  "dependency-audit",
];
const evidence = Object.fromEntries(
  jobs.map((name) => [name, { result: "success" }]),
);
const source = "a".repeat(40);
const context = {
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF: "refs/heads/main",
  GITHUB_REPOSITORY: "jwh3times/LeaseBook",
  GITHUB_SHA: source,
  GITHUB_RUN_ID: "123",
  GITHUB_RUN_ATTEMPT: "1",
  RELEASE_IMAGES_ENABLED: "true",
  CI_RESULTS: JSON.stringify(evidence),
  TRIVY_IMAGE: "aquasec/trivy@sha256:" + "f".repeat(64),
};

function run(file, env) {
  const result = spawnSync(bash, [file], {
    cwd: path.resolve(import.meta.dirname, ".."),
    encoding: "utf8",
    env: { ...process.env, ...context, ...env },
    timeout: 15000,
  });
  assert.ifError(result.error);
  return result;
}

test("publication requires positive evidence from every main CI job", () => {
  const check = (env) => run("scripts/release-evidence.sh", env);
  const passing = check({});
  assert.equal(passing.status, 0, passing.stderr);
  for (const change of [
    { GITHUB_EVENT_NAME: "pull_request" },
    { GITHUB_REF: "refs/heads/topic" },
    { GITHUB_REPOSITORY: "fork/LeaseBook" },
    { RELEASE_IMAGES_ENABLED: "" },
    { TRIVY_IMAGE: "aquasec/trivy:latest" },
    ...jobs.map((key) => ({
      CI_RESULTS: JSON.stringify({ ...evidence, [key]: undefined }),
    })),
    ...["skipped", "failure", "cancelled"].map((result) => ({
      CI_RESULTS: JSON.stringify({ ...evidence, backend: { result } }),
    })),
  ])
    assert.equal(check(change).status, 1, JSON.stringify(change));
});

test("CI passes main check results and the exact candidate outputs to verification", () => {
  const ci = readFileSync(
    new URL("../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  ).replaceAll("\r", "");
  const job = (name) =>
    ci.split("\n  " + name + ":\n")[1].split(/\n  [\w-]+:\n/)[0];
  const build = job("candidates");
  const verifyJob = job("verify-pair");
  assert.deepEqual(
    build
      .match(/^    needs: \[(.*)\]$/m)[1]
      .split(/,\s*/)
      .sort(),
    [...jobs].sort(),
  );
  assert.ok(build.includes("CI_RESULTS: ${{ toJSON(needs) }}"));
  assert.ok(build.includes("SOURCE_SHA: ${{ github.sha }}"));
  assert.match(
    build,
    /bash scripts\/release-evidence\.sh[\s\S]+run: bash scripts\/build-candidates\.sh \.$/m,
  );
  assert.match(verifyJob, /^    needs: candidates$/m);
  for (const [key, step, variable] of [
    ["runtime", "build", "RUNTIME_IMAGE"],
    ["migrator", "build", "MIGRATOR_IMAGE"],
    ["scanner", "evidence", "TRIVY_IMAGE"],
  ]) {
    assert.ok(
      build.includes(key + ": ${{ steps." + step + ".outputs." + key + " }}"),
    );
    assert.ok(
      verifyJob.includes(
        variable + ": ${{ needs.candidates.outputs." + key + " }}",
      ),
    );
  }
  assert.match(verifyJob, /run: bash scripts\/verify-release\.sh$/m);
});

const digest = (bytes) =>
  "sha256:" + createHash("sha256").update(bytes).digest("hex");
const registry = "ghcr.io/jwh3times/leasebook";
const runtime = registry + "@" + digest("app");
const migrator = registry + "-migrator@" + digest("job");

function verify(t, scenario = "ok", changes = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "release-pair-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fixture = path.join(dir, "verify.sh");
  writeFileSync(
    fixture,
    String.raw`
set -euo pipefail
RUNNER_TEMP=$(dirname "$0")
GITHUB_OUTPUT="$RUNNER_TEMP/output"
GITHUB_STEP_SUMMARY="$RUNNER_TEMP/summary"
git() { if [[ $SCENARIO == checkout ]]; then echo old; else echo "$GITHUB_SHA"; fi; }
gh() {
  local name
  name=$(basename "$2")
  local visibility=private
  if [[ $SCENARIO == public && $name == leasebook-migrator ]]; then visibility=public; fi
  printf '{"name":"%s","visibility":"%s"}' "$name" "$visibility"
}
curl() {
  if [[ "$*" == *"/manifests/"* ]]; then
    if [[ $SCENARIO == readable ]]; then printf 200; else printf 401; fi
    return
  fi
  while [[ $1 != --output ]]; do shift; done
  echo '{"errors":[{"code":"DENIED"}]}' > "$2"
  printf 403
}
docker() {
  echo "$*" >> "$RUNNER_TEMP/calls"
  case "$1 $2" in
    "login ghcr.io") cat >/dev/null ;;
    "buildx imagetools")
      case "$5" in
        ghcr.io/jwh3times/leasebook:"$GITHUB_SHA-123-1") printf app ;;
        ghcr.io/jwh3times/leasebook-migrator:"$GITHUB_SHA-123-1") printf job ;;
        ghcr.io/jwh3times/leasebook-releases@*)
          if [[ $SCENARIO == replaced ]]; then printf swapped; else printf record; fi ;;
        *) return 2 ;;
      esac ;;
    "pull --platform") [[ $SCENARIO != cold || "$*" != *migrator* ]] ;;
    "image inspect")
      local sha=$GITHUB_SHA
      if [[ $SCENARIO == stale && "$*" == *migrator* ]]; then sha=old; fi
      local repo=jwh3times/LeaseBook
      if [[ $SCENARIO == fork && "$*" == *migrator* ]]; then repo=other/LeaseBook; fi
      printf '{"org.opencontainers.image.source":"https://github.com/%s","org.opencontainers.image.revision":"%s"}' "$repo" "$sha" ;;
    "image save") printf tar ;;
    "run --rm")
      if [[ "$*" == *aquasec/trivy* ]]; then
        [[ $SCENARIO != scan || "$*" != *migrator* ]]
        if [[ $SCENARIO == empty && "$*" == *migrator* ]]; then printf '{"Results":[{"Packages":[]}]}'
        elif [[ $SCENARIO == malformed && "$*" == *migrator* ]]; then printf '{"Results":[{"Packages":"unknown"}]}'
        else printf '{"Results":[{"Packages":[{"Name":"fixture"}]}]}'; fi
      elif [[ $SCENARIO == ca && "$*" == *migrator* ]]; then
        printf wrong
      else
        cat infra/certs/supabase-root-2021.crt
      fi ;;
    "buildx build")
      cp "$RUNNER_TEMP/record/pair.json" "$RUNNER_TEMP/published"
      printf '{"containerimage.digest":"%s"}' "$RECORD_DIGEST" > "$RUNNER_TEMP/record-build.json" ;;
    *) return 2 ;;
  esac
}
source scripts/verify-release.sh
`,
  );
  const result = run(fixture, {
    SCENARIO: scenario,
    GITHUB_REPOSITORY_OWNER: "jwh3times",
    GITHUB_ACTOR: "test",
    GH_TOKEN: "fixture",
    RUNTIME_IMAGE: runtime,
    MIGRATOR_IMAGE: migrator,
    RECORD_DIGEST: digest("record"),
    ...changes,
  });
  const read = (name) =>
    existsSync(path.join(dir, name))
      ? readFileSync(path.join(dir, name), "utf8")
      : "";
  return {
    ...result,
    calls: read("calls"),
    record: read("published"),
    output: read("output"),
  };
}

test("a private release record identifies both cold-pulled, scanned images", (t) => {
  const r = verify(t);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const record = JSON.parse(r.record);
  assert.equal(record.commit, source);
  assert.equal(record.run, "123");
  assert.equal(record.attempt, "1");
  assert.equal(record.scanner, context.TRIVY_IMAGE);
  assert.equal(record.runtime, runtime);
  assert.equal(record.migrator, migrator);
  for (const image of [runtime, migrator]) {
    assert.ok(r.calls.includes("pull --platform linux/amd64 " + image));
    assert.ok(r.calls.includes("image save " + image));
    assert.ok(r.calls.includes("--entrypoint /probe " + image));
  }
  assert.equal(r.calls.match(/--exit-code 1/g)?.length, 2);
  assert.equal(
    r.output.trim(),
    "pair=" + registry + "-releases@" + digest("record"),
  );
});

test("missing and substituted digests cannot publish a pair", (t) => {
  for (const change of [
    { RUNTIME_IMAGE: "" },
    { MIGRATOR_IMAGE: "" },
    { RUNTIME_IMAGE: registry + "@" + digest("other") },
    { MIGRATOR_IMAGE: registry + "-migrator@" + digest("other") },
    { MIGRATOR_IMAGE: runtime },
  ]) {
    const r = verify(t, "ok", change);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /Missing or substituted/);
    assert.equal(r.record, "");
    assert.equal(r.output, "");
  }
});

test("a different checkout cannot request publication", (t) => {
  const r = verify(t, "checkout");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Checkout does not match/);
  assert.equal(r.calls, "");
});

for (const scenario of ["readable", "replaced"]) {
  test("no release reference for a " + scenario + " record", (t) => {
    const r = verify(t, scenario);
    assert.notEqual(r.status, 0);
    assert.ok(r.record);
    assert.equal(r.output, "");
  });
}

for (const scenario of [
  "public",
  "cold",
  "stale",
  "fork",
  "scan",
  "empty",
  "malformed",
  "ca",
]) {
  test("migrator failure blocks the complete record: " + scenario, (t) => {
    const r = verify(t, scenario);
    assert.notEqual(r.status, 0);
    assert.match(r.calls, /image save ghcr.io\/jwh3times\/leasebook@/);
    assert.equal(r.record, "");
    assert.equal(r.output, "");
  });
}
