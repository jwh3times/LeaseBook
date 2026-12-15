import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const bash =
  process.platform === "win32"
    ? path.join(process.env.ProgramFiles, "Git", "bin", "bash.exe")
    : "bash";
const runtimeImage = "ghcr.io/example/leasebook-demo@sha256:" + "a".repeat(64);
const migratorImage =
  "ghcr.io/example/leasebook-demo-migrator@sha256:" + "b".repeat(64);

function runRelease(t, scenario, runtime = runtimeImage) {
  const directory = mkdtempSync(
    path.join(os.tmpdir(), "leasebook-demo-release-"),
  );
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const shellDirectory = directory
    .replaceAll("\\", "/")
    .replace(/^([A-Z]):/i, (_, drive) => "/" + drive.toLowerCase());
  writeFileSync(
    path.join(directory, "az"),
    [
      "#!/usr/bin/env bash",
      'printf "%s\\n" "$*" >> "$DEMO_TEST_CALLS"',
      'case "$1 $2 $3 $4" in',
      '  "containerapp show --name lb-demo-app")',
      '    if [[ "$DEMO_TEST_SCENARIO" == unrestricted ]]; then echo false; else echo true; fi ;;',
      '  "containerapp job execution list")',
      '    if [[ "$DEMO_TEST_SCENARIO" == active ]]; then echo Running; fi ;;',
      '  "containerapp job start --name")',
      '    case "$DEMO_TEST_SCENARIO" in',
      "      start-error) echo lb-demo-migrate-abcd; exit 1 ;;",
      "      missing-execution) exit 0 ;;",
      "      *) echo lb-demo-migrate-abcd ;;",
      "    esac ;;",
      '  "containerapp job execution show")',
      '    case "$DEMO_TEST_SCENARIO" in',
      "      tls-failed) echo Failed ;;",
      "      cancelled) echo Cancelled ;;",
      "      timeout) echo Running ;;",
      "      status-error) exit 1 ;;",
      "      *) echo Succeeded ;;",
      "    esac ;;",
      '  "containerapp update --name lb-demo-app") echo "demo revision updated" ;;',
      '  *) echo "Unexpected Azure command" >&2; exit 2 ;;',
      "esac",
      "",
    ].join("\n"),
    { mode: 0o700 },
  );

  const result = spawnSync(bash, ["scripts/deploy-demo.sh"], {
    cwd: path.resolve(import.meta.dirname, ".."),
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: directory + path.delimiter + process.env.PATH,
      DEMO_TEST_CALLS: shellDirectory + "/calls",
      DEMO_TEST_SCENARIO: scenario,
      RESOURCE_GROUP: "lb-demo-rg",
      APP_NAME: "lb-demo-app",
      MIGRATOR_JOB_NAME: "lb-demo-migrate",
      RUNTIME_IMAGE: runtime,
      MIGRATOR_IMAGE: migratorImage,
      MIGRATION_WAIT_SECONDS: scenario === "timeout" ? "1" : "5",
    },
    timeout: 20_000,
  });
  assert.ifError(result.error);
  const log = path.join(directory, "calls");
  return { ...result, calls: existsSync(log) ? readFileSync(log, "utf8") : "" };
}

test("promotes the reviewed runtime digest after the exact migration succeeds", (t) => {
  const result = runRelease(t, "success");
  assert.equal(result.status, 0, result.stderr);
  const [app, existing, start, execution, update] = result.calls
    .trim()
    .split(/\r?\n/);
  assert.match(app, /^containerapp show /);
  assert.match(existing, /^containerapp job execution list /);
  assert.match(start, /^containerapp job start /);
  assert.ok(start.includes("--image " + migratorImage));
  assert.ok(
    start.includes(
      "ConnectionStrings__Migrations=secretref:connectionstrings-migrations",
    ),
  );
  assert.ok(start.includes("LEASEBOOK_REQUIRE_VERIFIED_POSTGRES_TLS=true"));
  assert.match(execution, /--job-execution-name lb-demo-migrate-abcd/);
  assert.ok(update.startsWith("containerapp update "));
  assert.ok(update.includes("--image " + runtimeImage));
  assert.doesNotMatch(update, /ingress|secret/);
});

for (const [scenario, error] of [
  ["unrestricted", /restricted HTTPS demo app/],
  ["active", /already has a nonterminal execution/],
  ["start-error", /job start failed/],
  ["missing-execution", /no unambiguous execution name/],
  ["tls-failed", /ended as Failed/],
  ["cancelled", /ended as Cancelled/],
  ["status-error", /could not read migration execution/],
  ["timeout", /timed out waiting/],
]) {
  test(
    "does not promote the app when the release encounters " + scenario,
    (t) => {
      const result = runRelease(t, scenario);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, error);
      assert.doesNotMatch(result.calls, /^containerapp update /m);
      if (["unrestricted", "active"].includes(scenario)) {
        assert.doesNotMatch(result.calls, /^containerapp job start /m);
      }
      if (["start-error", "missing-execution"].includes(scenario)) {
        assert.doesNotMatch(result.calls, /^containerapp job execution show /m);
      }
    },
  );
}

test("refuses a mutable runtime tag before contacting Azure", (t) => {
  const result = runRelease(
    t,
    "success",
    "ghcr.io/example/leasebook-demo:latest",
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /digest-pinned GHCR/);
  assert.equal(result.calls, "");
});
