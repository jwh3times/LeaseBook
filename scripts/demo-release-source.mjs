import { readFileSync } from "node:fs";

const [, , workflowId, repositoryId] = process.argv;
const run = JSON.parse(readFileSync(0, "utf8"));
if (
  String(run?.workflow_id) !== workflowId ||
  String(run?.head_repository?.id) !== repositoryId ||
  run?.event !== "push" ||
  run.head_branch !== "main" ||
  run.status !== "completed" ||
  run.conclusion !== "success" ||
  typeof run.head_sha !== "string" ||
  !/^[a-f0-9]{40}$/.test(run.head_sha)
) {
  console.error(
    "::error::Select a successful main push run of this repository's CI.",
  );
  process.exit(1);
}

console.log(run.head_sha);
