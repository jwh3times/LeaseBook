import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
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
const runtimeImage = "ghcr.io/jwh3times/leasebook@sha256:" + "a".repeat(64);
const migratorImage =
  "ghcr.io/jwh3times/leasebook-migrator@sha256:" + "b".repeat(64);
const ciRun = {
  workflow_id: 123,
  event: "push",
  head_branch: "main",
  head_repository: { id: 456 },
  status: "completed",
  conclusion: "success",
  head_sha: "c".repeat(40),
};

function selectSource(run) {
  return spawnSync(
    process.execPath,
    ["scripts/demo-release-source.mjs", "123", "456"],
    {
      cwd: path.resolve(import.meta.dirname, ".."),
      encoding: "utf8",
      input: JSON.stringify(run),
      timeout: 10_000,
    },
  );
}

test("selects the immutable source of the successful main CI run", () => {
  const result = selectSource(ciRun);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), ciRun.head_sha);
});

for (const [field, value] of Object.entries({
  workflow_id: 789,
  event: "pull_request",
  head_branch: "feature",
  head_repository: { id: 789 },
  status: "in_progress",
  conclusion: "failure",
  head_sha: "main",
})) {
  test("rejects a CI run with ineligible " + field, () => {
    const result = selectSource({ ...ciRun, [field]: value });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /successful main push run/);
    assert.equal(result.stdout, "");
  });
}

const workflow = readFileSync(
  new URL("../.github/workflows/deploy-demo.yml", import.meta.url),
  "utf8",
).replaceAll("\r", "");

test("production requires explicit enablement and manual dispatch on main", () => {
  const prod = readFileSync(
    new URL("../.github/workflows/deploy-prod.yml", import.meta.url),
    "utf8",
  ).replaceAll("\r", "");
  const job = prod.split("\n  deploy:\n")[1];
  assert.equal(
    job.match(/^    if: (.+)$/m)?.[1],
    "github.repository == 'jwh3times/LeaseBook' && github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && vars.PROD_DEPLOYMENT_ENABLED == 'true'",
  );
  assert.match(job, /^    environment: prod(?: #.*)?$/m);
});

const approval = { state: "approved", environments: [{ name: "demo" }] };
const dispatch = {
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_REF: "refs/heads/main",
  GITHUB_REPOSITORY: "jwh3times/LeaseBook",
  GITHUB_RUN_ATTEMPT: "1",
  DEMO_DEPLOYMENT_ENABLED: "true",
  DEMO_RELEASE_CLIENT_ID: "demo-client",
  RELEASE_CLIENT_ID: "demo-client",
};

function authorize(target, context, reviews = [approval]) {
  const result = spawnSync(
    process.execPath,
    ["scripts/release-target.mjs", target],
    {
      cwd: path.resolve(import.meta.dirname, ".."),
      encoding: "utf8",
      input: JSON.stringify(reviews),
      env: context,
    },
  );
  assert.ifError(result.error);
  if (result.status !== 0) {
    assert.match(
      result.stderr,
      /Release target, identity or approval did not match/,
    );
  }
  return result.status;
}

test("only a fresh approved demo dispatch can request the demo identity", () => {
  assert.equal(authorize("demo", dispatch), 0);
  assert.equal(authorize("staging", dispatch), 1);
  for (const change of [
    { GITHUB_EVENT_NAME: "push" },
    { GITHUB_RUN_ATTEMPT: "2" },
    { GITHUB_REF: "refs/heads/topic" },
    { GITHUB_REPOSITORY: "fork/LeaseBook" },
    { DEMO_DEPLOYMENT_ENABLED: "", STAGING_DEPLOYMENT_ENABLED: "true" },
    { RELEASE_CLIENT_ID: "staging-client" },
    { RELEASE_CLIENT_ID: "", DEMO_RELEASE_CLIENT_ID: "" },
  ]) {
    assert.equal(authorize("demo", { ...dispatch, ...change }), 1);
  }
  for (const reviews of [
    [],
    [approval, approval],
    { 0: approval, length: 1 },
    [{ ...approval, state: "rejected" }],
    [{ ...approval, environments: [{ name: "staging" }] }],
  ]) {
    assert.equal(authorize("demo", dispatch, reviews), 1);
  }
});

test("restricted staging only admits enabled main pushes with its own identity", () => {
  const push = {
    ...dispatch,
    GITHUB_EVENT_NAME: "push",
    CUSTOMER_STAGING_DEPLOYMENT_ENABLED: "true",
    STAGING_RELEASE_CLIENT_ID: "staging-client",
    RELEASE_CLIENT_ID: "staging-client",
  };
  assert.equal(authorize("customer-staging", push, []), 0);
  for (const change of [
    { CUSTOMER_STAGING_DEPLOYMENT_ENABLED: "" },
    { GITHUB_EVENT_NAME: "workflow_dispatch" },
    { GITHUB_REF: "refs/heads/other" },
    { RELEASE_CLIENT_ID: "demo-client" },
    { RELEASE_CLIENT_ID: "", STAGING_RELEASE_CLIENT_ID: "" },
    {
      RELEASE_CLIENT_ID: "DEMO-CLIENT",
      STAGING_RELEASE_CLIENT_ID: "DEMO-CLIENT",
    },
    { DEMO_RELEASE_CLIENT_ID: "STAGING-CLIENT" },
    { DEMO_RELEASE_CLIENT_ID: "" },
  ]) {
    assert.equal(authorize("customer-staging", { ...push, ...change }), 1);
  }
  assert.equal(authorize("staging", push), 1);
});

test("demo requests deployment only by opt-in and uses both build outputs directly", () => {
  const deploy = workflow.split("\n  deploy:\n")[1];
  assert.match(
    workflow,
    /      deploy:\n        description: [^\n]+\n        type: boolean\n        default: false/,
  );
  assert.match(deploy, /^    if: inputs\.deploy$/m);
  assert.match(deploy, /^    environment: demo$/m);
  assert.match(
    deploy,
    /actions\/runs\/\$GITHUB_RUN_ID\/approvals"[\s|]+node scripts\/release-target.mjs demo[\s\S]*uses: azure\/login/,
  );
  assert.match(deploy, /^    needs: build$/m);
  assert.match(deploy, /^      packages: read$/m);
  assert.match(
    deploy,
    /source scripts\/staging-packages\.sh[\s\S]*require_private.*\n[\s\S]*uses: azure\/login/,
  );
  for (const image of ["runtime", "migrator"]) {
    assert.ok(
      deploy.includes(
        image.toUpperCase() +
          "_IMAGE: ${{ needs.build.outputs." +
          image +
          " }}",
      ),
    );
  }
  assert.doesNotMatch(workflow, /imagetools create|^  publish:/m);
});

// Run the checked-in build step with offline command doubles. Record the push
// before returning build metadata so even a later failure cannot mask a leak.
function buildCandidates(t, scenario) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "demo-candidates-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const step = workflow
    .split("id: build\n")[1]
    .match(/^        run: bash (.+)$/m)[1];
  const script = path.join(dir, "build.sh");
  const helper = new URL("./staging-packages.sh", import.meta.url);
  if (existsSync(helper)) {
    mkdirSync(path.join(dir, "scripts"));
    copyFileSync(helper, path.join(dir, "scripts", "staging-packages.sh"));
    copyFileSync(
      new URL("./build-candidates.sh", import.meta.url),
      path.join(dir, "scripts", "build-candidates.sh"),
    );
  }
  writeFileSync(
    script,
    String.raw`
RUNNER_TEMP=.
GITHUB_OUTPUT=$PWD/outputs
GITHUB_STEP_SUMMARY=$PWD/summary
GITHUB_REPOSITORY_OWNER=example
GITHUB_REPOSITORY=example/project
GITHUB_SERVER_URL=https://github.com
GITHUB_ACTOR=test GH_TOKEN=fixture GHCR_TOKEN=fixture SOURCE_SHA=fixture
GITHUB_RUN_ID=1 GITHUB_RUN_ATTEMPT=1
git() { [[ "$*" == "-C release-source rev-parse HEAD" ]] && echo fixture; }
package_name() { if [[ $1 == runtime ]]; then printf leasebook; else printf leasebook-migrator; fi; }
fixture_digest() { printf %s "$1" | sha256sum | cut -d' ' -f1; }
gh() {
  local name
  case "$*" in
    "api users/example/packages/container/leasebook") name=runtime ;;
    "api users/example/packages/container/leasebook-migrator") name=migrator ;;
    *) return 2 ;;
  esac
  if [[ $name == migrator ]]; then
    case "$SCENARIO" in
      missing) return 1 ;;
      denied) echo '{"name":"leasebook-migrator","visibility":"private"}'; return 1 ;;
      public) echo '{"name":"leasebook-migrator","visibility":"public"}'; return ;;
      mismatch) name=runtime ;;
      malformed) echo '{'; return ;;
    esac
  fi
  if [[ $name == runtime && $SCENARIO == changed && -f runtime ]]; then return 1; fi
  if [[ $name == migrator && $SCENARIO == beforeSecond && -f runtime ]]; then return 1; fi
  printf '{"name":"%s","visibility":"private"}' "$(package_name "$name")"
}
curl() {
  if [[ $* == *"/manifests/"* ]]; then
    [[ $* == *"https://ghcr.io/v2/example/$(package_name "$target")/manifests/sha256:$(fixture_digest "$target")"* ]] || return 2
    if [[ $SCENARIO == readable && $target == migrator ]]; then printf 200
    elif [[ $target == migrator ]]; then printf 403
    else printf 401; fi
    return
  fi
  while [[ $1 != --output ]]; do shift; done
  if [[ $* == *migrator* && $SCENARIO == anonymous || $SCENARIO == exposed && -f migrator ]]; then
    echo '{}' > "$2"; printf 200; return
  fi
  if [[ $SCENARIO == unauthorized ]]; then
    echo '{"errors":[{"code":"UNAUTHORIZED"}]}' > "$2"; printf 401; return
  fi
  if [[ $SCENARIO == unexpected ]]; then
    echo '{"errors":[{"code":"DENIED"},{"code":"UNKNOWN"}]}' > "$2"; printf 403; return
  fi
  echo '{"errors":[{"code":"DENIED"}]}' > "$2"
  printf 403
}
docker() {
  case "$1 $2" in
    "login ghcr.io") cat >/dev/null ;;
    "buildx create") ;;
    "buildx build")
      local tag= pushed=no image= output=
      while (( $# )); do
        case $1 in
          --target) image=$2; shift ;;
          --tag) tag=$2; shift ;;
          --metadata-file) output=$2; shift ;;
          --push) pushed=yes ;;
        esac
        shift
      done
      [[ $pushed == yes ]] || return 2
      echo "push:$image"
      [[ $tag == "ghcr.io/example/$(package_name "$image"):fixture-1-1" ]] || return 2
      touch "$image"
      printf '{"containerimage.digest":"sha256:%s"}' "$(fixture_digest "$image")" > "$output" ;;
    "buildx imagetools")
      [[ $3 == inspect && $4 == --raw ]] || return 2
      [[ $5 == "ghcr.io/example/$(package_name "$target")@sha256:$(fixture_digest "$target")" ]] || return 2
      if [[ $SCENARIO == "$target-wrong" ]]; then printf swapped; else printf %s "$target"; fi ;;
    "run --rm") echo 'uses an SSL Mode that does not verify the server certificate'; return 1 ;;
    *) return 2 ;;
  esac
}
` +
      "source " +
      step,
  );
  const result = spawnSync(bash, ["build.sh"], {
    cwd: dir,
    env: { ...process.env, SCENARIO: scenario },
    encoding: "utf8",
    timeout: 15_000,
  });
  assert.ifError(result.error);
  assert.doesNotMatch(result.stderr, /Could not open file|command not found/);
  const output = path.join(dir, "outputs");
  result.outputs = existsSync(output) ? readFileSync(output, "utf8") : "";
  return result;
}

test("a rejected migrator leaves no runtime output for promotion", (t) => {
  const result = buildCandidates(t, "migrator-wrong");
  assert.equal(result.status, 1);
  assert.match(result.stdout, /push:migrator/);
  assert.equal(result.outputs, "");
});

for (const scenario of [
  "missing",
  "denied",
  "public",
  "mismatch",
  "malformed",
  "anonymous",
  "unexpected",
]) {
  test("candidate preflight blocks both pushes for " + scenario, (t) => {
    const result = buildCandidates(t, scenario);
    assert.doesNotMatch(result.stdout, /push:/);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /::error::.*leasebook/);
  });
}

test("candidate build accepts private packages with anonymous 401 denial", (t) => {
  const result = buildCandidates(t, "unauthorized");
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(result.stdout.trim(), "push:runtime\npush:migrator");
});

for (const scenario of ["changed", "beforeSecond", "exposed"]) {
  test("candidate build stops on visibility drift " + scenario, (t) => {
    const result = buildCandidates(t, scenario);
    assert.equal(result.status, 1, result.stderr + result.stdout);
    assert.match(result.stdout, /::error::.*leasebook/);
    assert.match(result.stdout, /push:runtime/);
    assert.equal(
      result.stdout.includes("push:migrator"),
      scenario === "exposed",
    );
  });
}

for (const scenario of ["runtime-wrong", "migrator-wrong", "readable"]) {
  test("candidate manifest verification rejects " + scenario, (t) => {
    const result = buildCandidates(t, scenario);
    assert.equal(result.status, 1, result.stderr + result.stdout);
    assert.match(result.stdout, /::error::.*manifest/);
    assert.equal(
      result.stdout.includes("push:migrator"),
      scenario !== "runtime-wrong",
    );
  });
}

test("rejects a staging login before contacting any demo workload", (t) => {
  const result = runRelease(t, "wrong-login");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /demo release identity/);
  assert.doesNotMatch(result.calls, /containerapp/);
});

for (const [field, value] of [
  ["APP_NAME", "lb-staging-app"],
  ["MIGRATOR_JOB_NAME", "lb-staging-migrate"],
]) {
  test("rejects a foreign " + field + " before Azure access", (t) => {
    const result = runRelease(t, "success", runtimeImage, { [field]: value });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Expected the demo app and migration job/);
    assert.equal(result.calls, "");
  });
}

function runRelease(t, scenario, runtime = runtimeImage, overrides = {}) {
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
      '  "account show --query user.name")',
      '    if [[ "$DEMO_TEST_SCENARIO" == wrong-login ]]; then echo staging-client; else echo demo-client; fi ;;',
      '  "containerapp show --name lb-demo-app")',
      '    if [[ "$*" == *latestReadyRevisionName* ]]; then',
      '      if [[ "$DEMO_TEST_SCENARIO" == unready ]]; then echo lb-demo-app--old; else echo lb-demo-app--new; fi',
      '    elif [[ "$DEMO_TEST_SCENARIO" == unrestricted || ( "$DEMO_TEST_SCENARIO" == multi-revision && "$*" == *activeRevisionsMode* ) ]]; then echo false; else echo true; fi ;;',
      '  "containerapp job show --name")',
      '    if [[ "$DEMO_TEST_SCENARIO" == retries ]]; then echo false; else echo true; fi ;;',
      '  "containerapp job execution list")',
      '    if [[ "$DEMO_TEST_SCENARIO" == active ]]; then echo lb-demo-migrate-running;',
      '    elif [[ "$*" != *"properties.status != \'Stopped\'"* ]]; then echo lb-demo-migrate-stopped; fi ;;',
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
      "      stopped) echo Stopped ;;",
      "      timeout) echo Running ;;",
      "      status-error) exit 1 ;;",
      "      *) echo Succeeded ;;",
      "    esac ;;",
      '  "containerapp update --name lb-demo-app") echo lb-demo-app--new ;;',
      '  "containerapp revision show --name")',
      '    if [[ "$DEMO_TEST_SCENARIO" == wrong-image ]]; then echo "$MIGRATOR_IMAGE"; else echo "$RUNTIME_IMAGE"; fi ;;',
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
      DEMO_RELEASE_CLIENT_ID: "demo-client",
      RESOURCE_GROUP: "lb-demo-rg",
      APP_NAME: "lb-demo-app",
      MIGRATOR_JOB_NAME: "lb-demo-migrate",
      ...overrides,
      RUNTIME_IMAGE: runtime,
      MIGRATOR_IMAGE: migratorImage,
      MIGRATION_WAIT_SECONDS: scenario === "timeout" ? "1" : "5",
      REVISION_WAIT_SECONDS: scenario === "unready" ? "1" : "5",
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
  const [
    identity,
    app,
    job,
    existing,
    start,
    execution,
    update,
    ready,
    deployed,
  ] = result.calls.trim().split(/\r?\n/);
  assert.match(identity, /^account show /);
  assert.match(app, /^containerapp show /);
  for (const query of [app, job]) {
    assert.match(
      query,
      /registries.*server == 'ghcr.io'.*passwordSecretRef == 'ghcr-pull'/,
    );
  }
  assert.match(app, /activeRevisionsMode == 'Single'/);
  assert.match(job, /^containerapp job show /);
  assert.match(job, /replicaRetryLimit == .0./);
  assert.match(job, /replicaCompletionCount == .1./);
  assert.match(job, /parallelism == .1./);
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
  assert.match(ready, /--query properties\.latestReadyRevisionName/);
  assert.match(deployed, /--revision lb-demo-app--new/);
  assert.match(result.stdout, /Ready demo revision: lb-demo-app--new/);
});

for (const [scenario, error] of [
  ["unrestricted", /restricted HTTPS demo app/],
  ["multi-revision", /restricted HTTPS demo app/],
  ["retries", /single-attempt manual migration job/],
  ["active", /already has a nonterminal execution/],
  ["start-error", /job start failed/],
  ["missing-execution", /no unambiguous execution name/],
  ["tls-failed", /ended as Failed/],
  ["cancelled", /ended as Cancelled/],
  ["stopped", /ended as Stopped/],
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
      if (
        ["unrestricted", "multi-revision", "retries", "active"].includes(
          scenario,
        )
      ) {
        assert.doesNotMatch(result.calls, /^containerapp job start /m);
      }
      if (["start-error", "missing-execution"].includes(scenario)) {
        assert.doesNotMatch(result.calls, /^containerapp job execution show /m);
      }
    },
  );
}

test("reports failure if Azure keeps the old revision ready", (t) => {
  const result = runRelease(t, "unready");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /revision lb-demo-app--new did not become ready/);
  assert.match(result.calls, /^containerapp update /m);
  assert.doesNotMatch(result.stdout, /Ready demo revision/);
});

test("rejects a ready revision with a different image digest", (t) => {
  const result = runRelease(t, "wrong-image");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /does not report the selected runtime digest/);
  assert.doesNotMatch(result.stdout, /Ready demo revision/);
});

test("accepts only the pinned demo runtime from the release owner", (t) => {
  const valid = runRelease(t, "success", runtimeImage);
  assert.equal(valid.status, 0, valid.stderr);
  for (const image of [
    "ghcr.io/jwh3times/leasebook:latest",
    runtimeImage.replace("jwh3times", "example"),
    runtimeImage.replace("leasebook@", "leasebook-demo@"),
    migratorImage,
  ]) {
    const result = runRelease(t, "success", image);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /digest-pinned GHCR/);
    assert.equal(result.calls, "");
  }
});
