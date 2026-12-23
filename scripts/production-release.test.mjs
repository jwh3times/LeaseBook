import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, before, describe } from "node:test";
import { brief, migrationRisk } from "./release-brief.mjs";
import {
  admit,
  promotion,
  rehearsalJob,
  rehearsalStep,
  tested,
} from "./release-candidate.mjs";

const root = path.resolve(import.meta.dirname, "..");
const bash =
  process.platform === "win32"
    ? path.join(process.env.ProgramFiles, "Git", "bin", "bash.exe")
    : "bash";
const image = (name, digit) =>
  "ghcr.io/jwh3times/" + name + "@sha256:" + digit.repeat(64);
const read = (file) =>
  readFileSync(path.join(root, file), "utf8").replaceAll("\r", "");

const pair = image("leasebook-releases", "1");
const record = {
  commit: "a".repeat(40),
  run: "7",
  attempt: "2",
  runtime: image("leasebook", "2"),
  migrator: image("leasebook-migrator", "3"),
};
const run = {
  id: 7,
  run_attempt: 2,
  workflow_id: 5,
  event: "push",
  head_branch: "main",
  head_repository: { id: 6 },
  status: "completed",
  conclusion: "success",
  head_sha: record.commit,
};
const job = {
  name: rehearsalJob,
  head_sha: record.commit,
  conclusion: "success",
  steps: [{ name: rehearsalStep, conclusion: "success" }],
};
const decide = ({
  reference = pair,
  record: r = record,
  run: u = run,
  jobs = [job],
} = {}) => admit(reference, r, u, jobs, "5", "6");
const candidate = { pair, ...record };
const current = {
  pair: image("leasebook-releases", "4"),
  commit: "b".repeat(40),
  run: "3",
  attempt: "1",
  runtime: image("leasebook", "5"),
  migrator: image("leasebook-migrator", "6"),
};

test("a pair with its own CI run and staging rehearsal is admitted unchanged", () => {
  assert.deepEqual(decide(), candidate);
});

test("a mismatched or substituted pair is refused", () => {
  for (const reference of [
    "ghcr.io/jwh3times/leasebook-releases:latest",
    image("leasebook", "1"),
    pair.replace("jwh3times", "example"),
  ])
    assert.throws(() => decide({ reference }), /immutable digest/);
  for (const change of [
    { commit: "c".repeat(40) },
    { run: "8" },
    { attempt: "1" },
    { runtime: record.migrator },
    { migrator: "ghcr.io/jwh3times/leasebook-migrator:latest" },
  ])
    assert.throws(
      () => decide({ record: { ...record, ...change } }),
      /does not match its CI run/,
    );
  for (const change of [
    { conclusion: "failure" },
    { event: "workflow_dispatch" },
    { head_branch: "topic" },
    { head_repository: { id: 9 } },
  ])
    assert.throws(
      () => decide({ run: { ...run, ...change } }),
      /successful main push run/,
    );
});

test("a published pair whose staging rehearsal was skipped or failed is untested", () => {
  const steps = (conclusion) => [{ name: rehearsalStep, conclusion }];
  for (const jobs of [
    [],
    [job, job],
    [{ ...job, name: "candidates" }],
    [{ ...job, conclusion: "failure" }],
    [{ ...job, head_sha: "c".repeat(40) }],
    [{ ...job, steps: [] }],
    [{ ...job, steps: undefined }],
    [{ ...job, steps: steps("skipped") }],
    [{ ...job, steps: steps("failure") }],
  ])
    assert.throws(() => decide({ jobs }), /never passed the staging rehearsal/);
});

test("a candidate needs the staging result that names its exact digests", () => {
  const result = {
    status: "passed",
    pair,
    commit: record.commit,
    runtime: record.runtime,
    migrator: record.migrator,
  };
  assert.equal(tested(candidate, result), candidate);
  for (const change of [
    { status: "failed" },
    { pair: image("leasebook-releases", "9") },
    { commit: "c".repeat(40) },
    // Another workflow's images, built from the same commit.
    { runtime: image("leasebook", "9") },
    { migrator: image("leasebook-migrator", "9") },
  ])
    assert.throws(
      () => tested(candidate, { ...result, ...change }),
      /covered different images/,
    );
  assert.throws(() => tested(candidate, undefined), /covered different images/);
});

test("the staging evidence names a step CI really runs", () => {
  const verify = read(".github/workflows/ci.yml")
    .split("\n  " + rehearsalJob + ":\n")[1]
    .split(/\n  [\w-]+:\n/)[0];
  assert.doesNotMatch(verify, /^    name:/m);
  const step = verify.split("      - name: " + rehearsalStep + "\n")[1];
  assert.match(step, /run: node scripts\/staging-rehearsal\.mjs/);
  assert.doesNotMatch(step, /continue-on-error/);
  assert.match(step, /tee [^\n]*"\$RUNNER_TEMP\/staging-rehearsal\.json"/);
  assert.match(step, /name: staging-rehearsal-\$\{\{ github\.run_attempt \}\}/);
  assert.match(step, /path: \$\{\{ runner\.temp \}\}\/staging-rehearsal\.json/);
});

test("approval covers exactly the release that was presented", () => {
  const release = { candidate, current };
  assert.deepEqual(promotion(candidate, current, undefined), release);
  assert.deepEqual(promotion(candidate, current, release), release);
  for (const approved of [
    null,
    { candidate: current, current: candidate },
    {
      ...release,
      candidate: { ...candidate, migrator: image("leasebook-migrator", "9") },
    },
  ])
    assert.throws(
      () => promotion(candidate, current, approved),
      /changed after it was presented/,
    );
  for (const same of [
    { commit: candidate.commit },
    { runtime: candidate.runtime },
  ])
    assert.throws(
      () => promotion(candidate, { ...current, ...same }, undefined),
      /already serves/,
    );
});

const rehearsal = {
  status: "passed",
  candidate: { runtime: candidate.runtime, migrator: candidate.migrator },
  current: { runtime: current.runtime, migrator: current.migrator },
  execution: "e".repeat(64),
  checks: ["https", "invariants"],
  review: [],
  journeys: current.commit,
};
const folder = "src/LeaseBook.Web/Migrations/";
const added = (name) => ({ status: "A", path: folder + name });
const up = (body) =>
  `void Up(MigrationBuilder b) { ${body} }\nvoid Down(MigrationBuilder b) { migrationBuilder.DropColumn(); }`;

test("migration risk flags everything that is not plainly additive", () => {
  const risk = (body) =>
    migrationRisk([added("20270101_X.cs")], () => up(body))[0];
  assert.deepEqual(risk("migrationBuilder.AddColumn<int>();"), {
    name: "20270101_X",
    operations: ["AddColumn"],
    review: false,
  });
  for (const body of [
    'migrationBuilder.CreateTable(name: "t"); migrationBuilder.CreateIndex(table: "t", unique: true);',
    'migrationBuilder.AddColumn<int>(table: "t", nullable: false, defaultValue: 0);',
    'migrationBuilder.AddColumn<int>(table: "t", nullable: true);',
  ])
    assert.equal(risk(body).review, false, body);
  for (const body of [
    'migrationBuilder.CreateIndex(table: "t", unique: true);',
    'migrationBuilder.CreateTable(name: "u"); migrationBuilder.CreateIndex(table: "t");',
    'migrationBuilder.AddColumn<int>(table: "t", nullable: false);',
    'migrationBuilder.CreateTable(name: "t"); Helper.Seed(migrationBuilder);',
    'migrationBuilder.AddColumn<int>(); migrationBuilder.DropColumn("x");',
    'migrationBuilder.Sql("UPDATE owners SET x = 1");',
    "migrationBuilder.AlterColumn<int>();",
    "migrationBuilder.CreateTable(); Rls.Apply(b);",
    "Helper(b);",
  ])
    assert.equal(risk(body).review, true, body);
  assert.deepEqual(
    migrationRisk(
      [
        added("20270101_X.Designer.cs"),
        { status: "M", path: folder + "AppDbContextModelSnapshot.cs" },
      ],
      () => "",
    ),
    [],
  );
  for (const status of ["M", "D"])
    assert.throws(
      () => migrationRisk([{ status, path: folder + "2026_Old.cs" }], () => ""),
      /already in production changed: 2026_Old/,
    );
});

test("the repository's own migrations are read correctly", () => {
  const source = (file) => read(file);
  const [additive, contracting] = migrationRisk(
    [
      added("20261111045433_M8_ReconciliationFinalizeHistory.cs"),
      added("20261128184530_M8_DropPropertyMgmtFeeBps.cs"),
    ],
    source,
  );
  assert.deepEqual(additive.operations, ["AddColumn"]);
  assert.equal(additive.review, false);
  assert.deepEqual(contracting.operations, ["DropColumn"]);
  assert.equal(contracting.review, true);
});

test("the approver sees the pair, changes, evidence, risk and rollback choice", () => {
  const text = brief({
    candidate,
    current,
    changes: ["abc1234 Preview late fees ```"],
    migrations: [
      { name: "2027_Drop", operations: ["DropColumn"], review: true },
    ],
    rehearsal,
    server: "https://github.com/jwh3times/LeaseBook",
  });
  for (const value of [
    candidate.pair,
    candidate.runtime,
    candidate.migrator,
    current.runtime,
    "Preview late fees",
    "/actions/runs/7/attempts/2",
    "`2027_Drop`: DropColumn (**review**)",
    "Read before approving",
    "never reversed automatically",
  ])
    assert.ok(text.includes(value), value);
  assert.equal(text.match(/```/g).length, 2);
  // A flagged migration alone rules out the plain rollback claim.
  assert.doesNotMatch(text, /application-only fault can return to it/);
});

test("the brief claims no more compatibility than the rehearsal showed", () => {
  const text = (change) =>
    brief({
      candidate,
      current,
      changes: [],
      migrations: [],
      rehearsal: { ...rehearsal, ...change },
      server: "",
    });
  assert.match(text(), /None\. No new migrations/);
  assert.match(text(), /passed its own journeys/);
  assert.match(text(), /Other write paths were not exercised/);
  assert.match(text(), /application-only fault can return to it/);
  const reviewed = text({ review: ["removed properties.name"] });
  assert.match(reviewed, /Read before approving/);
  assert.match(reviewed, /- `removed properties\.name`/);
  assert.doesNotMatch(reviewed, /application-only fault can return to it/);
  assert.match(
    text({ journeys: "d".repeat(40) }),
    /passed today's \(it shipped none\) journeys/,
  );
});

test("a rehearsal of another pair cannot support this approval", () => {
  for (const change of [
    { status: "failed" },
    { candidate: rehearsal.current },
    { current: rehearsal.candidate },
    {
      current: {
        ...rehearsal.current,
        migrator: image("leasebook-migrator", "9"),
      },
    },
    {
      candidate: {
        ...rehearsal.candidate,
        migrator: image("leasebook-migrator", "9"),
      },
    },
  ])
    assert.throws(
      () =>
        brief({
          candidate,
          current,
          changes: [],
          migrations: [],
          rehearsal: { ...rehearsal, ...change },
          server: "",
        }),
      /does not cover this release/,
    );
});

const dispatch = {
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_REF: "refs/heads/main",
  GITHUB_REPOSITORY: "jwh3times/LeaseBook",
  GITHUB_RUN_ATTEMPT: "1",
  PROD_DEPLOYMENT_ENABLED: "true",
  PROD_RELEASE_CLIENT_ID: "prod-client",
  DEMO_RELEASE_CLIENT_ID: "demo-client",
  RELEASE_CLIENT_ID: "prod-client",
};
const reviewed = {
  reviews: [{ state: "approved", environments: [{ name: "prod" }] }],
  environment: {
    name: "prod",
    can_admins_bypass: false,
    protection_rules: [
      {
        type: "required_reviewers",
        prevent_self_review: false,
        reviewers: [{ type: "User" }],
      },
      { type: "branch_policy" },
    ],
  },
};

function authorize(context = {}, input = {}) {
  const result = spawnSync(
    process.execPath,
    ["scripts/release-target.mjs", "prod"],
    {
      cwd: root,
      encoding: "utf8",
      env: { ...dispatch, ...context },
      input: JSON.stringify({ ...reviewed, ...input }),
    },
  );
  assert.ifError(result.error);
  return result.status;
}

test("every production release needs its own approval, self-authored ones included", () => {
  assert.equal(authorize(), 0);
  for (const change of [
    { PROD_DEPLOYMENT_ENABLED: "" },
    { GITHUB_EVENT_NAME: "push" },
    { GITHUB_REF: "refs/heads/hotfix" },
    { GITHUB_RUN_ATTEMPT: "2" },
    { RELEASE_CLIENT_ID: "demo-client" },
    { RELEASE_CLIENT_ID: "other-client" },
    { PROD_RELEASE_CLIENT_ID: "", RELEASE_CLIENT_ID: "" },
    { DEMO_RELEASE_CLIENT_ID: "PROD-CLIENT" },
    { DEMO_RELEASE_CLIENT_ID: "" },
  ])
    assert.equal(authorize(change), 1, JSON.stringify(change));
  const [approval] = reviewed.reviews;
  for (const reviews of [
    [],
    [approval, approval],
    [{ ...approval, state: "rejected" }],
    [{ ...approval, environments: [{ name: "demo" }] }],
  ])
    assert.equal(authorize({}, { reviews }), 1, JSON.stringify(reviews));
});

test("an approval counts only while nobody can bypass the gate", () => {
  assert.equal(authorize(), 0);
  const { environment } = reviewed;
  const [reviewers, branches] = environment.protection_rules;
  for (const change of [
    { can_admins_bypass: true },
    { can_admins_bypass: undefined },
    { name: "demo" },
    { protection_rules: [branches] },
    { protection_rules: [reviewers] },
    { protection_rules: [{ ...reviewers, reviewers: [] }, branches] },
  ])
    assert.equal(
      authorize({}, { environment: { ...environment, ...change } }),
      1,
      JSON.stringify(change),
    );
});

test("the workflow presents before it asks and never builds or skips the gate", () => {
  const workflow = read(".github/workflows/deploy-prod.yml");
  const [head, deploy] = workflow.split("\n  deploy:\n");
  assert.match(deploy, /^    needs: prepare$/m);
  assert.match(deploy, /release-target\.mjs prod[\s\S]*uses: azure\/login/);
  assert.match(deploy, /release-candidate\.mjs[\s\S]*uses: azure\/login/);
  assert.doesNotMatch(head, /id-token|secrets\.|environment:/);
  assert.match(head, /release-brief\.mjs .*GITHUB_STEP_SUMMARY/);
  assert.doesNotMatch(
    workflow.replace(/^\s*#.*$/gm, ""),
    /docker (build|push|tag)|buildx|imagetools create|always\(\)|continue-on-error/,
  );
  // Two inputs, both digests. There is no emergency or skip option to choose.
  assert.deepEqual(
    [...head.matchAll(/^      (\w+):\n        description/gm)].map((m) => m[1]),
    ["candidate_pair", "current_pair"],
  );
});

// A real history: the serving release, the approved one built on it, and another
// that migrated production but never became part of the approved one.
const history = {};
before(() => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "prod-history-"));
  const git = (...args) => {
    const result = spawnSync("git", args, {
      encoding: "utf8",
      input: "",
      env: {
        ...process.env,
        GIT_DIR: directory,
        GIT_AUTHOR_NAME: "test",
        GIT_AUTHOR_EMAIL: "test@example.com",
        GIT_COMMITTER_NAME: "test",
        GIT_COMMITTER_EMAIL: "test@example.com",
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  history.directory = directory;
  git("init", "--quiet", "--bare");
  const tree = git("mktree");
  history.serving = git("commit-tree", tree, "-m", "serving");
  const next = (name) =>
    git("commit-tree", tree, "-p", history.serving, "-m", name);
  history.release = next("release");
  history.abandoned = next("abandoned");
});
after(() => rmSync(history.directory, { recursive: true, force: true }));

async function deploy(t, scenario = "success", overrides = {}) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "prod-release-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const shell = directory
    .replaceAll("\\", "/")
    .replace(/^([A-Z]):/i, (_, drive) => "/" + drive.toLowerCase());
  writeFileSync(
    path.join(directory, "az"),
    String.raw`#!/usr/bin/env bash
echo "$*" >> "$CALLS"
kind=migrate
if [[ "$*" == *lb-prod-verify* ]]; then kind=verify; fi
case "$1 $2 $3" in
  "account show --query")
    if [[ $SCENARIO == wrong-login ]]; then echo demo-client; else echo prod-client; fi ;;
  "containerapp show --name")
    case "$*" in
      *latestReadyRevisionName*)
        if [[ $SCENARIO != unready ]] && grep -q '^containerapp update' "$CALLS"; then echo lb-prod-app--new
        else echo lb-prod-app--old; fi ;;
      *) if [[ $SCENARIO == unguarded ]]; then echo false; else echo true; fi ;;
    esac ;;
  "containerapp job show") if [[ $SCENARIO == "no-$kind" ]]; then exit 1; else echo true; fi ;;
  "containerapp job execution")
    if [[ $4 == list && "$*" == *startTime* ]]; then
      if [[ $SCENARIO == never-migrated ]]; then exit 0; fi
      if [[ $SCENARIO == tag-migrated ]]; then echo ghcr.io/jwh3times/leasebook-migrator:latest; else echo "$LAST_MIGRATOR"; fi
    elif [[ $4 == list ]]; then
      if [[ $SCENARIO == "busy-$kind" ]]; then echo running; fi
    elif [[ $SCENARIO == "failed-$kind" ]]; then echo Failed
    elif [[ $SCENARIO == "slow-$kind" ]]; then echo Running
    else echo Succeeded; fi ;;
  "containerapp job start")
    if [[ $SCENARIO == "unnamed-$kind" ]]; then exit 0; fi
    echo "lb-prod-$kind-abcd" ;;
  "containerapp update --name") echo lb-prod-app--new ;;
  "containerapp revision show")
    if [[ "$*" == *"--revision lb-prod-app--old "* ]]; then
      if [[ $SCENARIO == drifted ]]; then echo "$RUNTIME_IMAGE"; else echo "$CURRENT_RUNTIME_IMAGE"; fi
    elif [[ $SCENARIO == wrong-image ]]; then echo "$MIGRATOR_IMAGE"; else echo "$RUNTIME_IMAGE"; fi ;;
  "containerapp revision list")
    echo lb-prod-app--new
    if [[ $SCENARIO == lingering ]]; then echo lb-prod-app--old; fi ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o700 },
  );
  writeFileSync(
    path.join(directory, "node"),
    `#!/usr/bin/env bash
echo "probe $*" >> "$CALLS"
[[ $SCENARIO != probe-failed ]]
`,
    { mode: 0o700 },
  );
  writeFileSync(
    path.join(directory, "docker"),
    `#!/usr/bin/env bash
if [[ $1 == image ]]; then [[ $SCENARIO == unlabelled ]] || echo "$SCHEMA_COMMIT"; fi
`,
    { mode: 0o700 },
  );
  const options = {
    cwd: root,
    encoding: "utf8",
    timeout: 60000,
    env: {
      ...process.env,
      PATH: directory + path.delimiter + process.env.PATH,
      CALLS: shell + "/calls",
      SCENARIO: scenario,
      PROD_RELEASE_CLIENT_ID: "prod-client",
      RESOURCE_GROUP: "lb-prod-rg",
      APP_NAME: "lb-prod-app",
      MIGRATOR_JOB_NAME: "lb-prod-migrate",
      VERIFIER_JOB_NAME: "lb-prod-verify",
      RUNTIME_IMAGE: candidate.runtime,
      MIGRATOR_IMAGE: candidate.migrator,
      CURRENT_RUNTIME_IMAGE: current.runtime,
      GIT_DIR: history.directory,
      RELEASE_COMMIT: history.release,
      SCHEMA_COMMIT:
        scenario === "schema-ahead" ? history.abandoned : history.serving,
      LAST_MIGRATOR: current.migrator,
      // The verification job shares this limit with the migration before it.
      MIGRATION_WAIT_SECONDS: scenario === "slow-migrate" ? "1" : "5",
      REVISION_WAIT_SECONDS: ["unready", "lingering"].includes(scenario)
        ? "1"
        : "5",
      ...overrides,
    },
  };
  const result = await new Promise((resolve) =>
    execFile(
      bash,
      ["scripts/deploy-prod.sh"],
      options,
      (error, stdout, stderr) =>
        resolve({ status: error ? error.code : 0, stdout, stderr }),
    ),
  );
  const log = path.join(directory, "calls");
  const calls = existsSync(log) ? readFileSync(log, "utf8") : "";
  return { ...result, calls };
}

const migrated = /^containerapp job start --name lb-prod-migrate /m;
const updated = /^containerapp update /m;
const verified = /Production release verified/;

// Each case waits on its own shell, so a few run at once.
describe("the production deployment script", { concurrency: 6 }, () => {
  test("production migrates, rolls out and verifies the approved digests in that order", async (t) => {
    const result = await deploy(t);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, verified);
    const steps = result.calls
      .split("\n")
      .filter((line) => /job start|^containerapp update|^probe/.test(line));
    assert.equal(steps.length, 4, result.calls);
    assert.match(steps[0], migrated);
    assert.ok(steps[0].includes("--image " + candidate.migrator));
    assert.match(steps[1], updated);
    assert.ok(steps[1].includes("--image " + candidate.runtime));
    assert.equal(
      steps[2],
      "probe scripts/production-probe.mjs https://app.leasebook.io",
    );
    assert.match(steps[3], /job start --name lb-prod-verify /);
    assert.ok(steps[3].includes("--image " + candidate.runtime));
    assert.match(steps[3], /--args check-invariants /);
    assert.match(steps[3], /=secretref:connectionstrings-ops /);
    const asked = (start) =>
      result.calls.split("\n").find((line) => line.startsWith(start));
    const app = asked("containerapp show");
    assert.match(
      result.calls,
      /^containerapp job execution list --name lb-prod-migrate .*sort_by\(@, &properties\.startTime\)\[-1\]\.properties\.template/m,
    );
    const migrator = asked("containerapp job show --name lb-prod-migrate");
    const verifier = asked("containerapp job show --name lb-prod-verify");
    for (const clause of [
      "minReplicas >= `1`",
      "activeRevisionsMode == 'Single'",
      "allowInsecure == `false`",
      "passwordSecretRef == 'ghcr-pull'",
    ])
      assert.ok(app.includes(clause), clause);
    for (const query of [migrator, verifier])
      for (const clause of [
        "triggerType == 'Manual'",
        "replicaRetryLimit == `0`",
        "parallelism == `1`",
        "replicaTimeout <= `1800`",
      ])
        assert.ok(query.includes(clause), clause);
  });

  for (const [scenario, error] of [
    ["wrong-login", /production release identity/],
    ["unguarded", /HTTPS-only production app/],
    ["drifted", /does not serve the release/],
    ["no-migrate", /manual migration job/],
    ["busy-migrate", /migration job already has a nonterminal execution/],
    ["no-verify", /manual verification job/],
    ["busy-verify", /verification job already has a nonterminal execution/],
    ["never-migrated", /which release last migrated/],
    ["tag-migrated", /which release last migrated/],
    ["unlabelled", /which release last migrated/],
    ["schema-ahead", /which this release does not contain/],
  ])
    test(
      "production is untouched when preflight finds " + scenario,
      async (t) => {
        const result = await deploy(t, scenario);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, error);
        assert.doesNotMatch(result.calls, /job start|^containerapp update/m);
      },
    );

  for (const [scenario, error] of [
    ["unnamed-migrate", /no unambiguous execution name/],
    ["failed-migrate", /ended as Failed/],
    ["slow-migrate", /timed out waiting for migration/],
  ])
    test("the app never changes after " + scenario, async (t) => {
      const result = await deploy(t, scenario);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, error);
      assert.match(result.calls, migrated);
      assert.doesNotMatch(result.calls, updated);
    });

  for (const [scenario, error] of [
    ["unready", /did not become ready/],
    ["wrong-image", /does not report the selected runtime digest/],
    ["lingering", /is not the only active one/],
    ["probe-failed", /Production verification failed/],
    ["unnamed-verify", /verification job returned no unambiguous/],
    ["failed-verify", /Verification execution .* ended as Failed/],
    ["slow-verify", /timed out waiting for verification/],
  ])
    test("a rollout is not accepted after " + scenario, async (t) => {
      const result = await deploy(t, scenario);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, error);
      assert.doesNotMatch(result.stdout, verified);
    });

  test("production refuses foreign targets and unpinned images before Azure access", async (t) => {
    for (const change of [
      { APP_NAME: "lb-demo-app" },
      { MIGRATOR_JOB_NAME: "lb-demo-migrate" },
      { VERIFIER_JOB_NAME: "" },
      { RUNTIME_IMAGE: "ghcr.io/jwh3times/leasebook:latest" },
      { MIGRATOR_IMAGE: candidate.runtime },
      { RUNTIME_IMAGE: candidate.runtime + "0" },
      { MIGRATOR_IMAGE: candidate.migrator + ":latest" },
    ]) {
      const result = await deploy(t, "success", change);
      assert.equal(result.status, 1, JSON.stringify(change));
      assert.equal(result.calls, "");
    }
  });
});
