import { mkdirSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stagingDocker } from "./staging-docker.mjs";

export function pinned(image, name) {
  const prefix = "ghcr.io/jwh3times/" + name + "@sha256:";
  return (
    image?.startsWith(prefix) &&
    /^[0-9a-f]{64}$/.test(image.slice(prefix.length))
  );
}

export async function rehearse(env, target) {
  if (env.STAGING_REHEARSAL_ENABLED !== "true") return { status: "disabled" };
  if (
    env.GITHUB_EVENT_NAME !== "push" ||
    env.GITHUB_REF !== "refs/heads/main" ||
    env.GITHUB_REPOSITORY !== "jwh3times/LeaseBook" ||
    !/^[0-9a-f]{40}$/.test(env.GITHUB_SHA) ||
    !pinned(env.VERIFIED_PAIR, "leasebook-releases") ||
    !pinned(env.RUNTIME_IMAGE, "leasebook") ||
    !pinned(env.MIGRATOR_IMAGE, "leasebook-migrator")
  )
    throw new Error("Invalid candidate");
  const record = target.record();
  if (
    record.pair !== env.VERIFIED_PAIR ||
    record.commit !== env.GITHUB_SHA ||
    record.runtime !== env.RUNTIME_IMAGE ||
    record.migrator !== env.MIGRATOR_IMAGE ||
    !record.run ||
    record.run !== env.GITHUB_RUN_ID ||
    !record.attempt ||
    record.attempt !== env.GITHUB_RUN_ATTEMPT
  )
    throw new Error("Release record mismatch");
  return runPair(env, target);
}

// A start is not a success. Only the exact execution's clean exit counts.
export async function migrate(target, image, progress) {
  const execution = await target.migrate(image);
  if (!/^[0-9a-f]{64}$/.test(execution))
    throw new Error("Migration ID missing");
  progress.execution = execution;
  const record = await target.inspect(execution);
  const state = record?.State;
  if (
    record?.Id !== execution ||
    state?.Status !== "exited" ||
    state.ExitCode !== 0 ||
    state.OOMKilled !== false ||
    state.Error !== ""
  ) {
    throw new Error("Migration success unconfirmed for " + execution);
  }
  return execution;
}

async function runPair(env, target) {
  const lock = join(
    target.lockRoot ?? tmpdir(),
    "leasebook-staging-rehearsal.lock",
  );
  try {
    mkdirSync(lock);
  } catch (error) {
    if (error.code === "EEXIST")
      throw new Error("Staging rehearsal in progress");
    throw error;
  }
  const progress = { phase: "isolation" };
  let failed = false;
  try {
    if ((await target.prepare()) !== true)
      throw new Error("Isolation unconfirmed");
    progress.phase = "migration";
    const execution = await migrate(target, env.MIGRATOR_IMAGE, progress);
    progress.phase = "rollout";
    const revision = await target.rollout(env.RUNTIME_IMAGE);
    progress.phase = "smoke";
    progress.revision = revision;
    const evidence = await target.smoke();
    if (!/^[0-9a-f]{64}$/.test(revision) || evidence?.revision !== revision) {
      throw new Error("Serving revision unconfirmed");
    }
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
    if (
      !Array.isArray(evidence.checks) ||
      !checks.every((check) => evidence.checks.includes(check))
    )
      throw new Error("Incomplete staging checks");
    return {
      status: "passed",
      commit: env.GITHUB_SHA,
      pair: env.VERIFIED_PAIR,
      runtime: env.RUNTIME_IMAGE,
      migrator: env.MIGRATOR_IMAGE,
      execution,
      revision,
      checks,
    };
  } catch (error) {
    failed = true;
    throw Object.assign(error, { progress });
  } finally {
    try {
      try {
        await target.cleanup();
      } finally {
        rmdirSync(lock);
      }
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
  try {
    if (
      process.argv[2] === "--local" &&
      env.STAGING_REHEARSAL_ENABLED === "true"
    ) {
      if (
        env.GITHUB_ACTIONS ||
        ![env.RUNTIME_IMAGE, env.MIGRATOR_IMAGE].every((id) =>
          /^sha256:[a-f0-9]{64}$/.test(id),
        )
      )
        throw new Error("Local image IDs required outside Actions");
      const local = {
        RUNTIME_IMAGE: env.RUNTIME_IMAGE,
        MIGRATOR_IMAGE: env.MIGRATOR_IMAGE,
      };
      console.log(
        JSON.stringify({
          ...(await runPair(local, stagingDocker(local))),
          local: true,
        }),
      );
    } else {
      console.log(JSON.stringify(await rehearse(env, stagingDocker(env))));
    }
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
        .replace(/Password=\S+/gi, "Password=<redacted>"),
    );
    process.exitCode = 1;
  }
}
