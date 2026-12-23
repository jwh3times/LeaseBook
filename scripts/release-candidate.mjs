import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sourceCommit } from "./demo-release-source.mjs";
import { pinned } from "./staging-rehearsal.mjs";

export const rehearsalJob = "verify-pair";
export const rehearsalStep =
  "Rehearse the verified pair on an isolated network";

// A private record alone is not a tested release: it is published before the
// staging rehearsal runs, and that step is skipped when its switch is off.
export function admit(reference, record, run, jobs, workflowId, repositoryId) {
  if (!pinned(reference, "leasebook-releases"))
    throw new Error("Select a release record by its immutable digest.");
  const commit = sourceCommit(run, workflowId, repositoryId);
  if (
    record?.commit !== commit ||
    record.run !== String(run.id) ||
    record.attempt !== String(run.run_attempt) ||
    !pinned(record.runtime, "leasebook") ||
    !pinned(record.migrator, "leasebook-migrator")
  )
    throw new Error("The release record does not match its CI run.");
  const verified = jobs.filter((job) => job.name === rehearsalJob);
  const steps =
    verified[0]?.steps?.filter((step) => step.name === rehearsalStep) ?? [];
  if (
    verified.length !== 1 ||
    verified[0].head_sha !== commit ||
    verified[0].conclusion !== "success" ||
    steps.length !== 1 ||
    steps[0].conclusion !== "success"
  )
    throw new Error("This release never passed the staging rehearsal.");
  return {
    pair: reference,
    commit,
    run: record.run,
    attempt: record.attempt,
    runtime: record.runtime,
    migrator: record.migrator,
  };
}

// The packages also hold images other workflows pushed for the same commit, so
// the digests must be the ones that run rehearsed. Only the run itself can write
// its artifact. The serving release needs no such proof: production reports it.
export function tested(release, result) {
  if (
    result?.status !== "passed" ||
    ["pair", "commit", "runtime", "migrator"].some(
      (key) => result[key] !== release[key],
    )
  )
    throw new Error("The staging rehearsal covered different images.");
  return release;
}

export function promotion(candidate, current, approved) {
  if (
    candidate.commit === current.commit ||
    candidate.runtime === current.runtime
  )
    throw new Error("Production already serves this release.");
  const release = { candidate, current };
  if (approved !== undefined && !isDeepStrictEqual(approved, release))
    throw new Error("The release changed after it was presented for approval.");
  return release;
}

function run(command, ...args) {
  return execFileSync(command, args, {
    encoding: "utf8",
    timeout: 300000,
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

function rehearsed(release) {
  const directory = mkdtempSync(join(tmpdir(), "release-evidence-"));
  try {
    run(
      "gh",
      "run",
      "download",
      release.run,
      "--repo",
      process.env.GITHUB_REPOSITORY,
      "--name",
      "staging-rehearsal-" + release.attempt,
      "--dir",
      directory,
    );
    return JSON.parse(
      readFileSync(join(directory, "staging-rehearsal.json"), "utf8"),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function read(reference) {
  if (!pinned(reference, "leasebook-releases"))
    throw new Error("Select a release record by its immutable digest.");
  const repository = "repos/" + process.env.GITHUB_REPOSITORY;
  const api = (path) => JSON.parse(run("gh", "api", repository + path));
  // A scratch image has no command to run. Create it only to copy the record out.
  run("docker", "pull", "--quiet", reference);
  const id = run("docker", "create", reference, "none");
  let record;
  try {
    record = JSON.parse(
      run("sh", "-c", `docker cp "$1:/pair.json" - | tar -xO`, "read", id),
    );
  } finally {
    run("docker", "rm", id);
  }
  for (const key of ["run", "attempt"])
    if (!/^[1-9][0-9]*$/.test(record?.[key]))
      throw new Error("The release record does not match its CI run.");
  // Without the attempt the API reports the latest one, so any re-run would
  // make an accepted release look mismatched.
  const attempt = "/actions/runs/" + record.run + "/attempts/" + record.attempt;
  const release = admit(
    reference,
    record,
    api(attempt),
    api(attempt + "/jobs?per_page=100").jobs,
    String(api("/actions/workflows/ci.yml").id),
    process.env.GITHUB_REPOSITORY_ID,
  );
  for (const image of [release.runtime, release.migrator]) {
    run("docker", "pull", "--quiet", image);
    const revision = run(
      "docker",
      "image",
      "inspect",
      "--format",
      '{{index .Config.Labels "org.opencontainers.image.revision"}}',
      image,
    );
    if (revision !== release.commit)
      throw new Error("An image was not built from the recorded commit.");
  }
  return release;
}

if (import.meta.main) {
  const { CANDIDATE_PAIR, CURRENT_PAIR, APPROVED, GITHUB_OUTPUT } = process.env;
  try {
    const candidate = read(CANDIDATE_PAIR);
    const release = promotion(
      tested(candidate, rehearsed(candidate)),
      read(CURRENT_PAIR),
      APPROVED === undefined ? undefined : JSON.parse(APPROVED),
    );
    const output = JSON.stringify(release);
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `release=${output}\n`);
    console.log(output);
  } catch (error) {
    console.error("::error::" + error.message.split("\n")[0]);
    process.exitCode = 1;
  }
}
