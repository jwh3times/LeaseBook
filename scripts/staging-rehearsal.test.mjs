import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { rehearse } from "./staging-rehearsal.mjs";

const lockRoot = mkdtempSync(join(tmpdir(), "staging-test-"));
after(() => rmdirSync(lockRoot));

test("staging is disabled before any credentials, image or Docker access", () => {
  const result = spawnSync(
    process.execPath,
    ["scripts/staging-rehearsal.mjs"],
    {
      env: { ...process.env, STAGING_REHEARSAL_ENABLED: "", PATH: "" },
      encoding: "utf8",
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { status: "disabled" });
});

const candidate = {
  STAGING_REHEARSAL_ENABLED: "true",
  GITHUB_REPOSITORY: "jwh3times/LeaseBook",
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF: "refs/heads/main",
  GITHUB_SHA: "a".repeat(40),
  GITHUB_RUN_ID: "1",
  GITHUB_RUN_ATTEMPT: "1",
  VERIFIED_PAIR:
    "ghcr.io/jwh3times/leasebook-releases@sha256:" + "b".repeat(64),
  RUNTIME_IMAGE: "ghcr.io/jwh3times/leasebook@sha256:" + "c".repeat(64),
  MIGRATOR_IMAGE:
    "ghcr.io/jwh3times/leasebook-migrator@sha256:" + "d".repeat(64),
};

test("only verified main push candidates can reach the synthetic target", async () => {
  for (const change of [
    { GITHUB_EVENT_NAME: "workflow_dispatch" },
    { GITHUB_REF: "refs/heads/topic" },
    { GITHUB_REPOSITORY: "other/LeaseBook" },
    { GITHUB_SHA: "" },
    { VERIFIED_PAIR: "" },
    { RUNTIME_IMAGE: candidate.MIGRATOR_IMAGE },
    { MIGRATOR_IMAGE: "ghcr.io/jwh3times/leasebook-migrator:latest" },
  ]) {
    await assert.rejects(
      rehearse({ ...candidate, ...change }),
      /Invalid candidate/,
    );
  }
});

const execution = "e".repeat(64);
const record = {
  pair: candidate.VERIFIED_PAIR,
  commit: candidate.GITHUB_SHA,
  run: "1",
  attempt: "1",
  runtime: candidate.RUNTIME_IMAGE,
  migrator: candidate.MIGRATOR_IMAGE,
};
const revision = "f".repeat(64);
const checks = [
  "https",
  "ready",
  "sign-in",
  "permissions",
  "isolation",
  "posting",
  "statement",
  "onboarding",
  "invariants",
];

function synthetic() {
  return {
    lockRoot,
    serving: null,
    record: () => record,
    async prepare() {
      return true;
    },
    async migrate(image) {
      assert.equal(image, candidate.MIGRATOR_IMAGE);
      return execution;
    },
    async inspect(id) {
      assert.equal(id, execution);
      return {
        Id: id,
        State: { Status: "exited", ExitCode: 0, Error: "", OOMKilled: false },
      };
    },
    async rollout(runtime) {
      this.serving = runtime;
      return revision;
    },
    async smoke() {
      return this.serving ? { revision, checks } : null;
    },
    async cleanup() {},
  };
}

test("the exact completed migration admits its paired runtime and records evidence", async () => {
  const target = synthetic();
  const result = await rehearse(candidate, target);
  assert.equal(target.serving, candidate.RUNTIME_IMAGE);
  assert.deepEqual(result, {
    status: "passed",
    commit: candidate.GITHUB_SHA,
    pair: candidate.VERIFIED_PAIR,
    runtime: candidate.RUNTIME_IMAGE,
    migrator: candidate.MIGRATOR_IMAGE,
    execution,
    revision,
    checks,
  });
});

test("timeout, stale success and uncertain execution never start a revision", async () => {
  for (const change of [
    { Id: revision },
    { Id: "" },
    { State: null },
    { Status: "running" },
    { Status: "dead" },
    { ExitCode: 1 },
    { ExitCode: null },
    { OOMKilled: true },
    { Error: "failed" },
  ]) {
    const target = synthetic();
    const record = await target.inspect(execution);
    Object.assign(
      "Id" in change || "State" in change ? record : record.State,
      change,
    );
    target.inspect = async () => record;
    await assert.rejects(rehearse(candidate, target), /Migration/);
    assert.equal(target.serving, null);
  }
});

test("a second attempt cannot overlap an active staging rehearsal", async () => {
  const target = synthetic();
  const other = synthetic();
  target.smoke = async () => {
    await assert.rejects(rehearse(candidate, other), /in progress/);
    assert.equal(other.serving, null);
    return { revision, checks };
  };
  await rehearse(candidate, target);
  assert.equal((await rehearse(candidate, other)).status, "passed");
});

test("isolation failure, timeout or a different serving revision withholds passing evidence", async () => {
  for (const [phase, outcome] of [
    ["prepare", false],
    ["migrate", ""],
    ["inspect", new Error("docker wait timed out")],
    ["smoke", new Error("cross-org read succeeded")],
    ["smoke", { revision: execution, checks }],
    ["smoke", undefined],
  ]) {
    const target = synthetic();
    let disposed = false;
    target.cleanup = async () => {
      disposed = true;
    };
    target[phase] = async () => {
      if (outcome instanceof Error) throw outcome;
      return outcome;
    };
    await assert.rejects(rehearse(candidate, target));
    if (phase !== "smoke") assert.equal(target.serving, null);
    assert.equal(disposed, true);
  }
});

test("a cleanup failure preserves the original failure and last known IDs", async () => {
  const target = synthetic();
  target.cleanup = async () => {
    throw new Error("cleanup failed");
  };
  await assert.rejects(rehearse(candidate, target), {
    message: "cleanup failed",
    progress: { phase: "cleanup", execution, revision },
  });
  target.smoke = async () => {
    throw new Error("permission denied");
  };
  await assert.rejects(rehearse(candidate, target), {
    message: "permission denied",
    progress: { phase: "smoke", execution, revision, cleanupFailed: true },
  });
  target.inspect = async () => {
    throw new Error("timeout");
  };
  await assert.rejects(rehearse(candidate, target), {
    message: "timeout",
    progress: { phase: "migration", execution, cleanupFailed: true },
  });
});

test("a healthy revision alone is insufficient without each synthetic journey", async () => {
  const target = synthetic();
  for (const missing of checks) {
    target.smoke = async () => ({
      revision,
      checks: checks.filter((check) => check !== missing),
    });
    await assert.rejects(
      rehearse(candidate, target),
      /Incomplete staging checks/,
    );
  }
});

test("a substituted digest or stale verified build is rejected before migration", async () => {
  for (const change of [
    {
      runtime: candidate.RUNTIME_IMAGE.replaceAll(
        "c".repeat(64),
        "a".repeat(64),
      ),
    },
    {
      migrator: candidate.MIGRATOR_IMAGE.replaceAll(
        "d".repeat(64),
        "a".repeat(64),
      ),
    },
    { commit: "b".repeat(40) },
    { run: "2" },
    { attempt: "2" },
    { pair: candidate.VERIFIED_PAIR.replace("b".repeat(64), "a".repeat(64)) },
  ]) {
    const target = synthetic();
    target.record = () => ({ ...record, ...change });
    await assert.rejects(
      rehearse(candidate, target),
      /Release record mismatch/,
    );
    assert.equal(target.serving, null);
  }
});
