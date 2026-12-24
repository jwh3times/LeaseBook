import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const folder = "src/LeaseBook.Web/Migrations/";
// Additive operations. Anything else, raw SQL included, needs a person to read it.
const additive = new Set(["CreateTable", "AddColumn", "CreateIndex"]);

// Additive in name only: these can fail on real rows, lock a populated table, or
// refuse the serving release's writes.
function tightens(calls) {
  const tables = calls
    .filter(({ operation }) => operation === "CreateTable")
    .map(({ text }) => text.match(/\bname:\s*"(\w+)"/)?.[1]);
  return calls.some(({ operation, text }) => {
    const table = text.match(/\btable:\s*"(\w+)"/)?.[1];
    if (table && tables.includes(table)) return false;
    return (
      operation === "CreateIndex" ||
      (operation === "AddColumn" &&
        /\bnullable:\s*false/.test(text) &&
        !/\bdefaultValue(Sql)?:/.test(text))
    );
  });
}

export function migrationRisk(changes, source) {
  return changes
    .filter(
      ({ path }) =>
        !/(\.Designer|ModelSnapshot)\.cs$/.test(path) && path.endsWith(".cs"),
    )
    .map(({ status, path }) => {
      const name = path.slice(folder.length, -3);
      if (status !== "A")
        throw new Error("A migration already in production changed: " + name);
      const up = source(path).split(/\bvoid Down\(/)[0];
      const calls = up
        .split(/\bmigrationBuilder\s*\.\s*(?=\w)/)
        .slice(1)
        .map((text) => ({ operation: text.match(/^\w+/)[0], text }));
      const operations = [...new Set(calls.map((call) => call.operation))];
      // A helper hides the operations it adds, so it is never read as additive.
      const review =
        operations.length === 0 ||
        operations.some((operation) => !additive.has(operation)) ||
        tightens(calls) ||
        /\bRls\.|[(,]\s*migrationBuilder\s*[,)]/.test(up);
      return { name, operations, review };
    });
}

// What the rehearsal must have shown: a return from each fault an application can
// have by itself, then a stop for each breach that overrides one.
export const faults = ["startup", "readiness", "smoke"];
export const breaches = ["isolation", "integrity"];

// May a broken app return to the serving release without a person? Only when no
// schema change needs one to read it, and the rehearsal showed all of the above.
export function returnable(migrations, rehearsal) {
  return (
    !migrations.some((migration) => migration.review) &&
    rehearsal.review.length === 0 &&
    [...faults, ...breaches].every((fault) =>
      rehearsal.recovery?.includes(fault),
    )
  );
}

export function brief({
  candidate,
  current,
  changes,
  migrations,
  rehearsal,
  server,
}) {
  if (
    rehearsal?.status !== "passed" ||
    rehearsal.candidate.runtime !== candidate.runtime ||
    rehearsal.candidate.migrator !== candidate.migrator ||
    rehearsal.current.runtime !== current.runtime ||
    rehearsal.current.migrator !== current.migrator
  )
    throw new Error("The promotion rehearsal does not cover this release.");
  const flagged = migrations.filter((migration) => migration.review);
  const observed = rehearsal.review;
  const own = rehearsal.journeys === current.commit;
  const risk =
    migrations.length === 0 && observed.length === 0
      ? "None. No new migrations."
      : flagged.length === 0 && observed.length === 0
        ? "Low. Additive operations only."
        : `**Read before approving.** ${flagged.length} of ${migrations.length} migrations go beyond additive operations, and the rehearsal observed ${observed.length} schema or data changes to existing tables.`;
  const link = (release) =>
    `[\`${release.commit.slice(0, 12)}\`](${server}/commit/${release.commit})`;
  return [
    "## Production release for approval",
    "",
    "Approve only if every line below is what you intend to release. Reject it otherwise.",
    "",
    "| | Candidate | Serving now |",
    "| --- | --- | --- |",
    `| Commit | ${link(candidate)} | ${link(current)} |`,
    `| Record | \`${candidate.pair}\` | \`${current.pair}\` |`,
    `| Runtime | \`${candidate.runtime}\` | \`${current.runtime}\` |`,
    `| Migrator | \`${candidate.migrator}\` | \`${current.migrator}\` |`,
    "",
    "### Changes",
    "",
    "```text",
    ...changes.map((line) => line.replaceAll("```", "'''")),
    "```",
    "",
    "### Test evidence",
    "",
    `- [CI run ${candidate.run}, attempt ${candidate.attempt}](${server}/actions/runs/${candidate.run}/attempts/${candidate.attempt}): every required check and the staging rehearsal passed for this pair.`,
    `- Promotion rehearsal passed on synthetic books: ${rehearsal.checks.join(", ")}. Migration execution \`${rehearsal.execution}\`.`,
    "",
    "### Migration risk",
    "",
    risk,
    ...(migrations.length ? [""] : []),
    ...migrations.map(
      ({ name, operations, review }) =>
        `- \`${name}\`: ${operations.join(", ") || "no direct operations found"}${review ? " (**review**)" : ""}`,
    ),
    ...(observed.length ? ["", "Observed on existing tables:", ""] : []),
    ...observed.map((line) => "- `" + line.replaceAll("`", "'") + "`"),
    "",
    "### Rollback",
    "",
    `- The serving runtime passed ${own ? "its own" : "today's (it shipped none)"} journeys on the new schema: sign-in, permissions, isolation, posting, statements and onboarding import. Other write paths were not exercised.`,
    returnable(migrations, rehearsal)
      ? "- If the new app does not start, become ready or pass its checks, and the books are clean, production returns to it automatically. The rehearsal did this for each fault. Records the new app accepted before that stay, and the rehearsal did not cover the serving release reading them."
      : "- Production will not return to it automatically. An application fault halts for you. Before returning by hand, check that every item above leaves its other writes working.",
    "- An uncertain migration, or any failure that cannot be explained, halts for you. What serves then keeps serving, and its books may not have been checked.",
    "- A confirmed violation of an invariant, or a private endpoint that answers a visitor, stops production. That includes one found in the serving release before the migration. Resuming needs reconciliation and your authorization.",
    "- The migration is never reversed automatically.",
    "",
  ].join("\n");
}

if (import.meta.main) {
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 }).trim();
  try {
    const { candidate, current } = JSON.parse(process.env.RELEASE);
    try {
      git("merge-base", "--is-ancestor", current.commit, candidate.commit);
    } catch {
      throw new Error("The candidate does not contain the serving release.");
    }
    const range = [current.commit, candidate.commit];
    const rehearsal = JSON.parse(readFileSync(process.argv[2], "utf8"));
    const changed = git(
      "diff",
      "--no-renames",
      "--name-status",
      ...range,
      "--",
      folder,
    );
    const migrations = migrationRisk(
      changed
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [status, path] = line.split("\t");
          return { status, path };
        }),
      (path) => git("show", candidate.commit + ":" + path),
    );
    console.log(
      brief({
        candidate,
        current,
        changes: git(
          "log",
          "--first-parent",
          "--format=%h %s",
          range.join(".."),
        ).split("\n"),
        migrations,
        rehearsal,
        server:
          process.env.GITHUB_SERVER_URL + "/" + process.env.GITHUB_REPOSITORY,
      }),
    );
    // The deployment job acts on exactly what the approver read.
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(
        process.env.GITHUB_OUTPUT,
        `rollback=${returnable(migrations, rehearsal)}\n`,
      );
  } catch (error) {
    console.error("::error::" + error.message.split("\n")[0]);
    process.exitCode = 1;
  }
}
