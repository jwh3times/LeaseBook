import { isDeepStrictEqual } from "node:util";
import { productionDocker } from "./production-docker.mjs";
import { migrate, pinned } from "./staging-rehearsal.mjs";

const required = ["https", "ready", "access", "registration", "invariants"];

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

    // Existing columns must survive with their values, and the release still
    // serving must be able to read and write through the change.
    progress.phase = "compatibility";
    if (!isDeepStrictEqual(await target.books(before), before))
      throw new Error("Migration changed existing records");
    await target.probe();
    await target.journeys(current.runtime);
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

    return {
      status: "passed",
      current,
      candidate,
      execution,
      revision,
      compatibility: "previous runtime accepted on the expanded schema",
      checks: required,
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
    const result = await rehearsePromotion(pair, productionDocker());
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
