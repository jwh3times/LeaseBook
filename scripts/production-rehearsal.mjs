import { isDeepStrictEqual } from "node:util";
import { productionDocker } from "./production-docker.mjs";
import { breaches, faults } from "./release-brief.mjs";
import { migrate, pinned } from "./staging-rehearsal.mjs";

const required = ["https", "ready", "access", "registration", "invariants"];

// What a migration did to the tables that already existed. Posted history and
// row loss are never acceptable. Anything else may be the approved second half of
// an expand and contract change, so the approver reads it.
export function schemaReview(before, after) {
  const review = [];
  for (const [table, old] of Object.entries(before)) {
    const now = after[table];
    const refuse = (what) => {
      throw new Error("Migration " + what + " " + table);
    };
    if (!now) {
      if (old.appendOnly) refuse("removed append-only");
      review.push("removed table " + table);
      continue;
    }
    if (now.rows < old.rows) refuse("removed records from");
    const touched = Object.keys(old.columns).filter(
      (column) => now.columns[column] !== old.columns[column],
    );
    if (old.appendOnly && (touched.length || now.rows !== old.rows))
      refuse("changed append-only");
    if (old.appendOnly && !now.appendOnly)
      refuse("removed append-only protection from");
    if (now.rows > old.rows)
      review.push("added " + (now.rows - old.rows) + " rows to " + table);
    for (const column of touched)
      if (!(column in now.columns))
        review.push("removed " + table + "." + column);
      else if (now.rows === old.rows)
        review.push("rewrote " + table + "." + column);
    for (const rule of now.rules)
      if (!old.rules.includes(rule))
        review.push("new rule on " + table + ": " + rule);
  }
  return review;
}

// Runs the real deployment script with each fault an application can have by
// itself, then with each breach beside such a fault. `accepted` is what the books
// held before any of it.
async function rehearseRecovery(target, current, accepted) {
  const unchanged = async (books) => {
    if (!isDeepStrictEqual(await target.books(), books))
      throw new Error("Recovery changed the books");
  };
  const expect = async (name, fault, outcome, serving) => {
    const report = await target.release(fault);
    if (
      report.status !== 1 ||
      !outcome.test(report.outcome) ||
      report.serving !== serving ||
      report.kept !== true
    )
      throw new Error(
        "Recovery from " + name + " ended as: " + JSON.stringify(report),
      );
  };
  for (const fault of faults) {
    await expect(fault, fault, /^returned to the previous/, current.runtime);
    await unchanged(accepted);
  }
  // Another release must not resume a stopped production. Only an operator can.
  const stopped = async (breach) => {
    await expect(breach, breach, /^production is stopped/, null);
    const books = await target.books();
    await expect(breach, "startup", /^production was not changed/, null);
    await unchanged(books);
    return books;
  };
  await stopped("isolation");
  await unchanged(accepted);
  await target.resume();
  if (isDeepStrictEqual(await stopped("integrity"), accepted))
    throw new Error("The books were never broken");
  return [...faults, ...breaches];
}

// Promotes one release over another on a disposable target. The order is the
// contract: nothing serves the candidate until its own migration is confirmed
// and the release it replaces still works on the new schema.
export async function rehearsePromotion({ current, candidate }, target) {
  const progress = { phase: "isolation" };
  let failed = false;
  try {
    if ((await target.prepare()) !== true)
      throw new Error("Isolation unconfirmed");

    progress.phase = "baseline";
    await migrate(target, current.migrator, {});
    await target.seed(current.runtime);
    await target.serve(current.runtime);
    await target.probe();
    const before = await target.books();

    progress.phase = "migration";
    const execution = await migrate(target, candidate.migrator, progress);

    // The release still serving must be able to read and write through the change.
    progress.phase = "compatibility";
    const review = schemaReview(before, await target.books());
    await target.probe();
    const journeys = await target.journeys(current.runtime);
    const accepted = await target.books();

    progress.phase = "rollout";
    const revision = await target.serve(candidate.runtime);
    progress.revision = revision;

    progress.phase = "verification";
    const evidence = await target.verify();
    if (!/^[0-9a-f]{64}$/.test(revision) || evidence?.revision !== revision)
      throw new Error("Serving revision unconfirmed");
    if (
      !Array.isArray(evidence.checks) ||
      !required.every((check) => evidence.checks.includes(check))
    )
      throw new Error("Incomplete production checks");
    if (!isDeepStrictEqual(await target.books(), accepted))
      throw new Error("Verification changed the books");

    // A schema change someone must read first rules out an automatic return, so
    // there is none to rehearse.
    progress.phase = "recovery";
    const recovery = review.length
      ? []
      : await rehearseRecovery(target, current, accepted);

    return {
      status: "passed",
      current,
      candidate,
      execution,
      revision,
      review,
      journeys,
      checks: required,
      recovery,
    };
  } catch (error) {
    failed = true;
    throw Object.assign(error, { progress });
  } finally {
    try {
      await target.cleanup();
    } catch (error) {
      if (!failed)
        throw Object.assign(error, {
          progress: { ...progress, phase: "cleanup" },
        });
      progress.cleanupFailed = true;
    }
  }
}

if (import.meta.main) {
  const env = process.env;
  const hosted = Boolean(env.GITHUB_ACTIONS);
  try {
    const release = (runtime, migrator) => {
      // Actions may only rehearse published digests, a workstation only local IDs.
      const valid = hosted
        ? pinned(runtime, "leasebook") && pinned(migrator, "leasebook-migrator")
        : [runtime, migrator].every((id) => /^sha256:[a-f0-9]{64}$/.test(id));
      if (!valid) throw new Error("Both releases need exact image digests");
      return { runtime, migrator };
    };
    const pair = {
      current: release(env.CURRENT_RUNTIME_IMAGE, env.CURRENT_MIGRATOR_IMAGE),
      candidate: release(env.RUNTIME_IMAGE, env.MIGRATOR_IMAGE),
    };
    const result = await rehearsePromotion(pair, productionDocker(pair));
    console.log(JSON.stringify(hosted ? result : { ...result, local: true }));
  } catch (error) {
    console.log(
      JSON.stringify({
        status: "failed",
        phase: "admission",
        ...error.progress,
        code: error.code,
      }),
    );
    console.error(
      error.message
        .split("\n")[0]
        .replace(/Password=[^;\s]+/gi, "Password=<redacted>"),
    );
    process.exitCode = 1;
  }
}
