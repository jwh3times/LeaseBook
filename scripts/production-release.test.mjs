import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, before, describe } from "node:test";
import { brief, migrationRisk, returnable } from "./release-brief.mjs";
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
  recovery: ["startup", "readiness", "smoke", "isolation", "integrity"],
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
  // A flagged migration alone rules out an automatic return.
  assert.match(text, /will not return to it automatically/);
  assert.doesNotMatch(text, /returns to it automatically/);
});

test("an automatic return is offered only when every part of it was proven", () => {
  const additive = { name: "x", operations: ["AddColumn"], review: false };
  assert.equal(returnable([], rehearsal), true);
  assert.equal(returnable([additive], rehearsal), true);
  assert.equal(
    returnable([additive, { ...additive, review: true }], rehearsal),
    false,
  );
  for (const change of [
    { review: ["new rule on properties: UNIQUE (name)"] },
    { recovery: [] },
    { recovery: undefined },
    // Each fault, and the broken books that must override them, was rehearsed.
    ...rehearsal.recovery.map((missing) => ({
      recovery: rehearsal.recovery.filter((fault) => fault !== missing),
    })),
  ])
    assert.equal(
      returnable([], { ...rehearsal, ...change }),
      false,
      JSON.stringify(change),
    );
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
  assert.match(text(), /returns to it automatically/);
  assert.match(text(), /confirmed violation .* stops production/);
  // What the approver cannot assume from the rehearsal.
  assert.match(text(), /did not cover the serving release reading them/);
  assert.match(text({ recovery: [] }), /will not return to it automatically/);
  const reviewed = text({ review: ["removed properties.name"] });
  assert.match(reviewed, /Read before approving/);
  assert.match(reviewed, /- `removed properties\.name`/);
  assert.match(reviewed, /will not return to it automatically/);
  assert.doesNotMatch(reviewed, /returns to it automatically/);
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

test("the deployment is told exactly what the approver read", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "prod-brief-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => {
    const result = spawnSync(
      "git",
      ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args],
      { cwd: directory, encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const commit = (name, body) => {
    mkdirSync(path.join(directory, folder), { recursive: true });
    writeFileSync(path.join(directory, folder, name + ".cs"), up(body));
    git("add", ".");
    git("commit", "--quiet", "-m", name);
    return git("rev-parse", "HEAD");
  };
  git("init", "--quiet");
  const serving = commit("1_Old", "");
  const additive = commit("2_Add", "migrationBuilder.AddColumn<int>();");
  const contracting = commit("3_Drop", 'migrationBuilder.DropColumn("x");');
  const present = (from, to, change = {}) => {
    const output = path.join(directory, "output");
    writeFileSync(output, "");
    const report = path.join(directory, "rehearsal.json");
    writeFileSync(report, JSON.stringify({ ...rehearsal, ...change }));
    const result = spawnSync(
      process.execPath,
      [path.join(root, "scripts/release-brief.mjs"), report],
      {
        cwd: directory,
        encoding: "utf8",
        env: {
          ...process.env,
          GITHUB_OUTPUT: output,
          RELEASE: JSON.stringify({
            candidate: { ...candidate, commit: to },
            current: { ...current, commit: from },
          }),
        },
      },
    );
    return { ...result, output: readFileSync(output, "utf8") };
  };
  const offered = present(serving, additive);
  assert.equal(offered.status, 0, offered.stderr);
  assert.equal(offered.output, "rollback=true\n");
  assert.match(offered.stdout, /returns to it automatically/);
  for (const [to, change] of [
    [contracting, {}],
    [additive, { recovery: [] }],
  ]) {
    const refused = present(serving, to, change);
    assert.equal(refused.status, 0, refused.stderr);
    assert.equal(refused.output, "rollback=false\n");
    assert.match(refused.stdout, /will not return to it automatically/);
  }
  // Nothing was presented, so nothing is offered.
  const foreign = present(additive, serving);
  assert.equal(foreign.status, 1);
  assert.equal(foreign.output, "");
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
  // What the approver read is what the script is told.
  assert.match(head, /rollback: \$\{\{ steps\.brief\.outputs\.rollback \}\}/);
  assert.match(head, / id: brief\n(?!      - )[\s\S]*?release-brief\.mjs/);
  assert.match(
    deploy,
    /ROLLBACK_PROVEN: \$\{\{ needs\.prepare\.outputs\.rollback \}\}/,
  );
  assert.match(
    deploy,
    /RESUME_REVISION: \$\{\{ vars\.PROD_RESUME_REVISION \}\}/,
  );
  // A return waits for four job executions. GitHub must not end the run during one.
  const jobWait = Number(
    read("scripts/release-app.sh").match(/MIGRATION_WAIT_SECONDS:-(\d+)/)[1],
  );
  const limit = Number(deploy.match(/^    timeout-minutes: (\d+)$/m)[1]);
  const rollouts = 45;
  assert.ok(limit >= (4 * jobWait) / 60 + rollouts, String(limit));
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

// Runs the real script against an Azure stand-in that keeps the app's state. A
// scenario is a list of faults. A trailing number says which occurrence fails:
// the first update is the candidate, the second a return to the serving release.
const revision = (name) => "lb-prod-app--" + name;
async function deploy(t, scenario = "", overrides = {}) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "prod-release-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const shell = directory
    .replaceAll("\\", "/")
    .replace(/^([A-Z]):/i, (_, drive) => "/" + drive.toLowerCase());
  const stopped = scenario.split(" ").includes("stopped");
  writeFileSync(
    path.join(directory, "active"),
    stopped ? "" : revision("old") + "\n",
  );
  writeFileSync(path.join(directory, "ready"), revision("old") + "\n");
  writeFileSync(
    path.join(directory, "images"),
    `${revision("old")} ${scenario === "drifted" ? candidate.runtime : current.runtime}\n`,
  );
  writeFileSync(
    path.join(directory, "az"),
    String.raw`#!/usr/bin/env bash
cd "$STATE"
echo "$*" >> calls
has() { [[ " $SCENARIO " == *" $1 "* ]]; }
nth() { grep -c -- "$1" calls; }
after() { local flag=$1; shift; while [[ $1 != "$flag" ]]; do shift; done; echo "$2"; }
kind=migrate
if [[ "$*" == *lb-prod-verify* ]]; then kind=verify; fi
case "$1 $2 $3" in
  "account show --query")
    if has wrong-login; then echo demo-client; else echo prod-client; fi ;;
  "containerapp show --name")
    case "$*" in
      *latestReadyRevisionName*)
        if has slow-read && [[ $(nth latestReadyRevisionName) == 3 ]]; then sleep 3; fi
        cat ready ;;
      *) if has unguarded; then echo false; else echo true; fi ;;
    esac ;;
  "containerapp job show") if has "no-$kind"; then exit 1; else echo true; fi ;;
  "containerapp job execution")
    if [[ $4 == list && "$*" == *startTime* ]]; then
      if has never-migrated; then exit 0; fi
      if has tag-migrated; then echo ghcr.io/jwh3times/leasebook-migrator:latest; else echo "$LAST_MIGRATOR"; fi
    elif [[ $4 == list ]]; then
      if has "busy-$kind"; then echo running; fi
    else
      execution=$(after --job-execution-name "$@")
      execution=${"$"}{execution#lb-prod-}
      if [[ "$*" == *detailedStatus* ]]; then
        if [[ "$*" != *"[?name=='verify'].code"* ]]; then exit 0; fi
        if has "violated-$execution" || has "cancelled-$execution"; then echo 3
        elif has "crashed-$execution"; then echo 134
        elif has "failed-$execution"; then echo 1; fi
      elif has "failed-$execution" || has "violated-$execution" || has "crashed-$execution" || has "unexplained-$execution"; then echo Failed
      elif has "cancelled-$execution"; then echo Cancelled
      elif has "slow-$execution"; then echo Running
      else echo Succeeded; fi
    fi ;;
  "containerapp job start")
    n=$(nth "^containerapp job start --name lb-prod-$kind ")
    if has "unnamed-$kind-$n"; then exit 0; fi
    echo "lb-prod-$kind-$n" ;;
  "containerapp update --name")
    n=$(nth "^containerapp update ")
    if has "unconfirmed-$n"; then exit 1; fi
    echo "lb-prod-app--r$n $(after --image "$@")" >> images
    if has "unready-$n"; then echo "lb-prod-app--r$n" >> active
    else
      if ! has "lingering-$n"; then : > active; fi
      echo "lb-prod-app--r$n" >> active
      echo "lb-prod-app--r$n" > ready
    fi
    echo "lb-prod-app--r$n" ;;
  "containerapp revision show")
    name=$(after --revision "$@")
    if has "wrong-image-${"$"}{name#lb-prod-app--}"; then echo "$MIGRATOR_IMAGE"
    else sed -n "s/^$name //p" images; fi ;;
  "containerapp revision list")
    if has unlistable; then exit 1; fi
    if has unlisted && [[ -f deactivated ]]; then rm deactivated; exit 1; fi
    cat active ;;
  "containerapp revision deactivate")
    touch deactivated
    if has stuck; then exit 1; fi
    grep -vx -- "$(after --revision "$@")" active > rest; mv rest active ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o700 },
  );
  writeFileSync(
    path.join(directory, "node"),
    String.raw`#!/usr/bin/env bash
echo "probe $*" >> "$STATE/calls"
n=$(grep -c ^probe "$STATE/calls")
for fault in $SCENARIO; do
  if [[ $fault == "probe-$n:"* ]]; then exit "${"$"}{fault#*:}"; fi
done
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
  const waits = (...faults) => faults.some((fault) => scenario.includes(fault));
  const options = {
    cwd: root,
    encoding: "utf8",
    timeout: 60000,
    env: {
      ...process.env,
      PATH: directory + path.delimiter + process.env.PATH,
      STATE: shell,
      SCENARIO: scenario,
      PROD_RELEASE_CLIENT_ID: "prod-client",
      RESOURCE_GROUP: "lb-prod-rg",
      APP_NAME: "lb-prod-app",
      MIGRATOR_JOB_NAME: "lb-prod-migrate",
      VERIFIER_JOB_NAME: "lb-prod-verify",
      RUNTIME_IMAGE: candidate.runtime,
      MIGRATOR_IMAGE: candidate.migrator,
      CURRENT_RUNTIME_IMAGE: current.runtime,
      ROLLBACK_PROVEN: "true",
      RESUME_REVISION: "",
      GIT_DIR: history.directory,
      RELEASE_COMMIT: history.release,
      SCHEMA_COMMIT:
        scenario === "schema-ahead" ? history.abandoned : history.serving,
      LAST_MIGRATOR: current.migrator,
      // The verification job shares this limit with the migration before it.
      MIGRATION_WAIT_SECONDS: waits("slow-migrate", "slow-verify") ? "6" : "30",
      // Stopping shares this limit, and a loaded machine needs time for it.
      REVISION_WAIT_SECONDS: waits("slow-read")
        ? "3"
        : waits("stuck", "lingering")
          ? "2"
          : waits("unready")
            ? waits("violated", ":3", "stopped")
              ? "10"
              : "2"
            : "30",
      POLL_SECONDS: "1",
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
  const state = (file) => {
    const at = path.join(directory, file);
    return existsSync(at) ? readFileSync(at, "utf8").trim() : "";
  };
  const images = Object.fromEntries(
    state("images")
      .split("\n")
      .map((line) => line.split(" ")),
  );
  const calls = state("calls");
  return {
    ...result,
    calls,
    active: state("active").split("\n").filter(Boolean),
    serving: state("active") === state("ready") ? images[state("ready")] : null,
    // What changed or checked production, in order.
    steps: calls
      .split("\n")
      .filter((line) =>
        /job start|^containerapp (update|revision deactivate)|^probe/.test(
          line,
        ),
      )
      .map((line) => {
        const release = line.includes(current.runtime)
          ? " current"
          : line.includes(candidate.runtime)
            ? " candidate"
            : "";
        if (line.startsWith("probe")) return "probe";
        if (line.includes("lb-prod-migrate")) return "migrate";
        if (line.includes("lb-prod-verify")) return "sweep" + release;
        return line.includes("deactivate") ? "stop" : "serve" + release;
      }),
  };
}

const outcome = (text) => new RegExp("^Outcome: " + text, "m");
const unchanged = outcome("production was not changed");
const accepted = outcome("accepted");
const returned = outcome("returned to the previous release");
const halted = outcome("halted for an operator");
const contained = outcome("production is stopped");

// Each case waits on its own shell, so a few run at once.
describe("the production deployment script", { concurrency: 6 }, () => {
  test("production migrates, rolls out and verifies the approved digests in that order", async (t) => {
    const result = await deploy(t);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, accepted);
    assert.equal(result.serving, candidate.runtime);
    assert.deepEqual(result.steps, [
      "probe",
      "sweep current",
      "migrate",
      "serve candidate",
      "probe",
      "sweep candidate",
    ]);
    const lines = result.calls.split("\n");
    const asked = (start) => lines.find((line) => line.startsWith(start));
    assert.ok(
      asked("containerapp job start --name lb-prod-migrate ").includes(
        "--image " + candidate.migrator,
      ),
    );
    assert.equal(
      asked("probe"),
      "probe scripts/production-probe.mjs https://app.leasebook.io",
    );
    const sweep = asked("containerapp job start --name lb-prod-verify ");
    assert.match(sweep, /--args check-invariants /);
    assert.match(sweep, /=secretref:connectionstrings-ops /);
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
    ["unlistable", /Could not read which revisions are active/],
  ])
    test(
      "production is untouched when preflight finds " + scenario,
      async (t) => {
        const result = await deploy(t, scenario);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, error);
        assert.match(result.stdout, unchanged);
        assert.deepEqual(result.steps, []);
      },
    );

  // The compatible fallback is available in every one of these. The migration
  // alone rules it out.
  for (const [scenario, error] of [
    ["unnamed-migrate-1", /no unambiguous execution name/],
    ["failed-migrate-1", /ended as Failed/],
    // Only a sweep of the books can report them broken.
    ["violated-migrate-1", /ended as Failed/],
    ["slow-migrate-1", /timed out waiting for migration/],
  ])
    test(
      "an uncertain migration halts with nothing returned: " + scenario,
      async (t) => {
        const result = await deploy(t, scenario);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, error);
        assert.match(result.stdout, halted);
        assert.deepEqual(result.steps, ["probe", "sweep current", "migrate"]);
        assert.equal(result.serving, current.runtime);
      },
    );

  for (const scenario of [
    "unready-1",
    // Azure takes longer to answer than the time left at the last read.
    "unready-1 slow-read",
    "probe-2:1",
  ])
    test(
      "an application fault returns to the previous release and verifies it: " +
        scenario,
      async (t) => {
        const result = await deploy(t, scenario);
        // The release still failed, whatever serves now.
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stdout, returned);
        assert.doesNotMatch(result.stdout, accepted);
        assert.deepEqual(result.steps, [
          "probe",
          "sweep current",
          "migrate",
          "serve candidate",
          // Isolation and the books, before anything returns.
          "probe",
          "sweep current",
          "serve current",
          "probe",
          "sweep current",
        ]);
        assert.equal(result.serving, current.runtime);
        assert.deepEqual(result.active, [revision("r2")]);
        for (const evidence of [
          "lb-prod-migrate-1",
          revision("old"),
          revision("r1"),
          revision("r2"),
          "lb-prod-verify-1",
          "lb-prod-verify-2",
          "lb-prod-verify-3",
        ])
          assert.ok(result.stdout.includes(evidence), evidence);
      },
    );

  for (const [scenario, error, overrides] of [
    // Compatibility was not proven for this release.
    ["unready-1", /not proven compatible/, { ROLLBACK_PROVEN: "false" }],
    // The previous release was already unhealthy, so it is no place to return to.
    ["probe-1:1 unready-1", /was not healthy before/],
    ["probe-1:2 probe-2:1", /was not healthy before/],
    // The books could not be checked.
    ["unready-1 failed-verify-2", /ended as Failed/],
    ["unready-1 crashed-verify-2", /ended as Failed/],
    ["unready-1 unexplained-verify-2", /ended as Failed/],
    ["unready-1 cancelled-verify-2", /ended as Cancelled/],
    ["unready-1 slow-verify-2", /timed out waiting for verification/],
    ["probe-2:1 unnamed-verify-2", /no unambiguous execution name/],
    // The release still serving does not work on the new schema after all.
    ["unready-1 probe-2:1", /no longer passes the production checks/],
    ["unready-1 probe-2:2", /no longer passes the production checks/],
    // Not plainly the application's fault.
    ["probe-2:2", /could not be explained/],
    ["probe-2:127", /could not be explained/],
    ["wrong-image-r1", /does not report the selected runtime digest/],
    ["unconfirmed-1", /no confirmed revision/],
    ["lingering-1", /is not the only active one/],
    ["failed-verify-2", /ended as Failed/],
    ["crashed-verify-2", /ended as Failed/],
    ["slow-verify-2", /timed out waiting for verification/],
  ])
    test(
      "a failure that is not provably safe halts instead: " +
        scenario +
        JSON.stringify(overrides ?? ""),
      async (t) => {
        const result = await deploy(t, scenario, overrides);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, error);
        assert.match(result.stdout, halted);
        assert.ok(!result.steps.includes("serve current"), result.calls);
        assert.ok(!result.steps.includes("stop"), result.calls);
      },
    );

  for (const [scenario, overrides] of [
    ["violated-verify-2"],
    ["probe-2:3"],
    // Simultaneous faults: each would return to the previous release by itself.
    ["unready-1 violated-verify-2"],
    ["probe-2:1 violated-verify-2"],
    // The release still serving is the one exposed.
    ["unready-1 probe-2:3"],
    // Containment never waits on whether a return was possible.
    ["unready-1 violated-verify-2", { ROLLBACK_PROVEN: "false" }],
    ["unready-1 probe-2:3", { ROLLBACK_PROVEN: "false" }],
    ["probe-1:1 unready-1 violated-verify-2"],
    ["violated-verify-2 unlisted"],
  ])
    test(
      "a confirmed integrity or isolation failure stops production: " +
        scenario +
        JSON.stringify(overrides ?? ""),
      async (t) => {
        const result = await deploy(t, scenario, overrides);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stdout, contained);
        assert.deepEqual(result.active, []);
        assert.ok(!result.steps.includes("serve current"), result.calls);
        // Stopped revisions keep their configuration and logs.
        assert.ok(result.stdout.includes(revision("r1")));
        assert.doesNotMatch(result.calls, /delete|restart| activate/);
        assert.equal(result.steps.filter((s) => s === "migrate").length, 1);
      },
    );

  // Also what the next release meets when an earlier stop could not be confirmed.
  test("a breach found before the release stops production without migrating", async (t) => {
    const exposed = await deploy(t, "probe-1:3");
    assert.deepEqual(exposed.steps, ["probe", "stop"]);
    const broken = await deploy(t, "violated-verify-1");
    assert.deepEqual(broken.steps, ["probe", "sweep current", "stop"]);
    for (const result of [exposed, broken]) {
      assert.equal(result.status, 1);
      assert.match(result.stdout, contained);
      assert.deepEqual(result.active, []);
    }
  });

  test("books that cannot be checked first refuse the release", async (t) => {
    const result = await deploy(t, "failed-verify-1");
    assert.equal(result.status, 1);
    assert.match(result.stdout, unchanged);
    assert.deepEqual(result.steps, ["probe", "sweep current"]);
    assert.equal(result.serving, current.runtime);
  });

  for (const [scenario, expected, error] of [
    ["unready-1 unready-2", halted, /did not become ready either/],
    ["unready-1 lingering-2", halted, /is not the only active one/],
    ["unready-1 probe-3:1", halted, /did not pass the production checks/],
    ["unready-1 probe-3:2", halted, /did not pass the production checks/],
    ["unready-1 failed-verify-3", halted, /ended as Failed/],
    ["unready-1 probe-3:3", contained, /exposes private data/],
    ["unready-1 violated-verify-3", contained, /invariant is violated/],
  ])
    test(
      "a return that cannot be verified is not a recovery: " + scenario,
      async (t) => {
        const result = await deploy(t, scenario);
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stdout, expected);
        assert.match(result.stderr, error);
        assert.doesNotMatch(result.stdout, returned);
        // The app did change back, so the evidence must not deny it.
        if (expected === halted)
          assert.match(result.stdout, /Outcome: .*put back.*NOT verified/);
        // One attempt. A second failure never starts another change.
        assert.equal(result.steps.filter((s) => /^serve/.test(s)).length, 2);
      },
    );

  for (const scenario of [
    "violated-verify-2 stuck",
    // An unanswered listing is not an empty one.
    "violated-verify-2 stuck unlisted",
  ])
    test(
      "a stop that cannot be confirmed says production may still be serving: " +
        scenario,
      async (t) => {
        const result = await deploy(t, scenario);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /may still be serving/);
        assert.match(result.stdout, outcome("PRODUCTION MAY STILL BE SERVING"));
        assert.doesNotMatch(result.stdout, contained);
      },
    );

  test("a polling interval that would hammer or outlast Azure is refused", async (t) => {
    for (const POLL_SECONDS of ["0", "16", "x"]) {
      const result = await deploy(t, "", { POLL_SECONDS });
      assert.equal(result.status, 1, POLL_SECONDS);
      assert.match(result.stderr, /polling interval/);
      assert.deepEqual(result.steps, []);
    }
  });

  test("a stopped production refuses every release until resuming it is authorized", async (t) => {
    for (const RESUME_REVISION of ["", revision("other"), "yes"]) {
      const result = await deploy(t, "stopped", { RESUME_REVISION });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Production is stopped/);
      assert.match(result.stdout, unchanged);
      assert.deepEqual(result.steps, []);
    }
    // Left in place, it would authorize resuming from the next stop as well.
    const stale = await deploy(t, "", { RESUME_REVISION: revision("old") });
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /Remove PROD_RESUME_REVISION/);
    assert.deepEqual(stale.steps, []);
  });

  test("an authorized resume needs clean books before anything changes", async (t) => {
    const resume = { RESUME_REVISION: revision("old") };
    const clean = await deploy(t, "stopped", resume);
    assert.equal(clean.status, 0, clean.stderr);
    assert.match(clean.stdout, accepted);
    assert.deepEqual(clean.steps, [
      "sweep current",
      "migrate",
      "serve candidate",
      "probe",
      "sweep candidate",
    ]);
    for (const fault of ["violated-verify-1", "failed-verify-1"]) {
      const result = await deploy(t, "stopped " + fault, resume);
      assert.equal(result.status, 1);
      assert.match(result.stdout, unchanged);
      assert.deepEqual(result.steps, ["sweep current"]);
      assert.deepEqual(result.active, []);
    }
  });

  // Left running, it would let the next release through without authorization.
  const notAccepted = "The resumed release was not accepted.";
  for (const [fault, reason] of [
    ["failed-migrate-1", notAccepted],
    ["unready-1", notAccepted],
    ["probe-1:1", notAccepted],
    ["probe-1:2", notAccepted],
    ["probe-1:3", "exposes private data."],
    ["wrong-image-r1", notAccepted],
    ["failed-verify-2", notAccepted],
    ["violated-verify-2", "A trust invariant is violated."],
  ])
    test(
      "a resume that is not accepted is stopped again: " + fault,
      async (t) => {
        const result = await deploy(t, "stopped " + fault, {
          RESUME_REVISION: revision("old"),
        });
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stdout, contained);
        assert.equal(result.stdout.match(/^Outcome: /gm).length, 1);
        // A confirmed breach is named, so the operator knows what to reconcile.
        assert.ok(result.stdout.includes(reason), result.stdout);
        assert.deepEqual(result.active, []);
        assert.ok(!result.steps.includes("serve current"));
      },
    );

  test("production refuses foreign targets and unpinned images before Azure access", async (t) => {
    for (const change of [
      { APP_NAME: "lb-demo-app" },
      { MIGRATOR_JOB_NAME: "lb-demo-migrate" },
      { VERIFIER_JOB_NAME: "" },
      { RUNTIME_IMAGE: "ghcr.io/jwh3times/leasebook:latest" },
      { MIGRATOR_IMAGE: candidate.runtime },
      { RUNTIME_IMAGE: candidate.runtime + "0" },
      { MIGRATOR_IMAGE: candidate.migrator + ":latest" },
      { CURRENT_RUNTIME_IMAGE: "ghcr.io/jwh3times/leasebook:latest" },
      { ROLLBACK_PROVEN: "" },
      { ROLLBACK_PROVEN: "yes" },
    ]) {
      const result = await deploy(t, "", change);
      assert.equal(result.status, 1, JSON.stringify(change));
      assert.equal(result.calls, "");
    }
  });
});
