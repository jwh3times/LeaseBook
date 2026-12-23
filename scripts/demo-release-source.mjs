import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function sourceCommit(run, workflowId, repositoryId) {
  if (
    String(run?.workflow_id) !== workflowId ||
    String(run?.head_repository?.id) !== repositoryId ||
    run?.event !== "push" ||
    run.head_branch !== "main" ||
    run.status !== "completed" ||
    run.conclusion !== "success" ||
    typeof run.head_sha !== "string" ||
    !/^[a-f0-9]{40}$/.test(run.head_sha)
  )
    throw new Error(
      "Select a successful main push run of this repository's CI.",
    );
  return run.head_sha;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , workflowId, repositoryId] = process.argv;
  try {
    const run = JSON.parse(readFileSync(0, "utf8"));
    console.log(sourceCommit(run, workflowId, repositoryId));
  } catch (error) {
    console.error("::error::" + error.message);
    process.exit(1);
  }
}
