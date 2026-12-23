import assert from "node:assert/strict";
import test from "node:test";
import { rehearsePromotion } from "./production-rehearsal.mjs";

const image = (name, digit) =>
  "ghcr.io/jwh3times/" + name + "@sha256:" + digit.repeat(64);
const current = {
  runtime: image("leasebook", "a"),
  migrator: image("leasebook-migrator", "b"),
};
const candidate = {
  runtime: image("leasebook", "c"),
  migrator: image("leasebook-migrator", "d"),
};
const executions = {
  [current.migrator]: "1".repeat(64),
  [candidate.migrator]: "2".repeat(64),
};
const revisions = {
  [current.runtime]: "3".repeat(64),
  [candidate.runtime]: "4".repeat(64),
};
const checks = ["https", "ready", "access", "registration", "invariants"];
const ledger = { journal_lines: { columns: ["id"], rows: 2, digest: "x" } };

// Records what an operator could observe: which image serves, which schema is
// applied and what the books hold.
function synthetic(overrides = {}) {
  return {
    serving: null,
    schema: [],
    entries: 0,
    disposed: false,
    async prepare() {
      return true;
    },
    async migrate(migrator) {
      this.schema.push(migrator);
      return executions[migrator];
    },
    async inspect(id) {
      return {
        Id: id,
        State: { Status: "exited", ExitCode: 0, Error: "", OOMKilled: false },
      };
    },
    async seed(runtime) {
      assert.equal(runtime, current.runtime);
      this.entries = 2;
    },
    async serve(runtime) {
      this.serving = runtime;
      return revisions[runtime];
    },
    async probe() {},
    async journeys(runtime) {
      assert.equal(runtime, current.runtime);
      this.entries++;
    },
    async books() {
      return structuredClone({ ...ledger, entries: this.entries });
    },
    async verify() {
      return { revision: revisions[this.serving], checks };
    },
    async cleanup() {
      this.disposed = true;
    },
    ...overrides,
  };
}

const promote = (target) => rehearsePromotion({ current, candidate }, target);

test("the paired candidate replaces the serving release and leaves its books untouched", async () => {
  const target = synthetic();
  assert.deepEqual(await promote(target), {
    status: "passed",
    current,
    candidate,
    execution: executions[candidate.migrator],
    revision: revisions[candidate.runtime],
    compatibility: "previous runtime accepted on the expanded schema",
    checks,
  });
  assert.equal(target.serving, candidate.runtime);
  assert.deepEqual(target.schema, [current.migrator, candidate.migrator]);
  assert.equal(target.disposed, true);
});

test("an unconfirmed candidate migration leaves the previous release serving", async () => {
  for (const change of [
    { Id: "9".repeat(64) },
    { State: null },
    { State: { Status: "running" } },
    { State: { Status: "exited", ExitCode: 1, Error: "", OOMKilled: false } },
    { State: { Status: "exited", ExitCode: 0, Error: "", OOMKilled: true } },
  ]) {
    const target = synthetic();
    const inspect = target.inspect;
    target.inspect = async (id) =>
      id === executions[candidate.migrator]
        ? { ...(await inspect(id)), ...change }
        : inspect(id);
    await assert.rejects(promote(target), {
      message: /Migration success unconfirmed/,
      progress: {
        phase: "migration",
        execution: executions[candidate.migrator],
      },
    });
    assert.equal(target.serving, current.runtime);
    assert.equal(target.disposed, true);
  }
});

test("a migration that rewrites or removes existing records never reaches rollout", async () => {
  for (const after of [
    { ...ledger, entries: 1 },
    {
      ...ledger,
      entries: 2,
      journal_lines: { ...ledger.journal_lines, digest: "y" },
    },
    new Error("Migration removed properties.mgmt_fee_bps"),
  ]) {
    const target = synthetic();
    const books = target.books;
    let calls = 0;
    target.books = async function (baseline) {
      if (++calls !== 2) return books.call(this);
      assert.deepEqual(baseline, { ...ledger, entries: 2 });
      if (after instanceof Error) throw after;
      return after;
    };
    await assert.rejects(promote(target), {
      message: /Migration (changed existing records|removed)/,
      progress: {
        phase: "compatibility",
        execution: executions[candidate.migrator],
      },
    });
    assert.equal(target.serving, current.runtime);
  }
});

test("a previous release that cannot work on the new schema blocks rollout", async () => {
  for (const step of ["probe", "journeys"]) {
    const target = synthetic();
    const original = target[step];
    target[step] = async function (...args) {
      if (this.schema.length === 2) throw new Error("column does not exist");
      return original.apply(this, args);
    };
    await assert.rejects(promote(target), {
      message: "column does not exist",
      progress: {
        phase: "compatibility",
        execution: executions[candidate.migrator],
      },
    });
    assert.equal(target.serving, current.runtime);
  }
});

test("success is withheld when any production check is missing or fails", async () => {
  const outcomes = [
    ...checks.map((missing) => ({
      revision: revisions[candidate.runtime],
      checks: checks.filter((check) => check !== missing),
    })),
    { revision: revisions[current.runtime], checks },
    undefined,
    new Error("registration is open"),
  ];
  for (const outcome of outcomes) {
    const target = synthetic({
      async verify() {
        if (outcome instanceof Error) throw outcome;
        return outcome;
      },
    });
    await assert.rejects(promote(target), (error) => {
      assert.equal(error.progress.phase, "verification");
      assert.equal(error.progress.revision, revisions[candidate.runtime]);
      return true;
    });
  }
});

test("an unidentified serving revision is refused even when both reports agree", async () => {
  for (const revision of [undefined, "", "latest"]) {
    const target = synthetic();
    const serve = target.serve;
    target.serve = async function (runtime) {
      await serve.call(this, runtime);
      return runtime === candidate.runtime ? revision : revisions[runtime];
    };
    target.verify = async () => ({ revision, checks });
    await assert.rejects(promote(target), /Serving revision unconfirmed/);
  }
});

test("verification that writes to the books is a failed release", async () => {
  const target = synthetic();
  const verify = target.verify;
  target.verify = async function () {
    this.entries++;
    return verify.call(this);
  };
  await assert.rejects(promote(target), /Verification changed the books/);
});

test("unconfirmed isolation stops before any image runs", async () => {
  const target = synthetic({ prepare: async () => false });
  await assert.rejects(promote(target), /Isolation unconfirmed/);
  assert.deepEqual(target.schema, []);
  assert.equal(target.disposed, true);
});

test("a cleanup failure withholds success but never hides an earlier failure", async () => {
  const cleanup = async () => {
    throw new Error("cleanup failed");
  };
  await assert.rejects(promote(synthetic({ cleanup })), {
    message: "cleanup failed",
    progress: {
      phase: "cleanup",
      execution: executions[candidate.migrator],
      revision: revisions[candidate.runtime],
    },
  });
  const failing = synthetic({ cleanup, prepare: async () => false });
  await assert.rejects(promote(failing), {
    message: "Isolation unconfirmed",
    progress: { phase: "isolation", cleanupFailed: true },
  });
});
