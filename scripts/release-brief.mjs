import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const folder = "src/LeaseBook.Web/Migrations/";
// Additive operations. Anything else, raw SQL included, needs a person to read it.
const additive = new Set(["CreateTable", "AddColumn", "CreateIndex"]);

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
      const operations = [
        ...new Set(
          [...up.matchAll(/\bmigrationBuilder\s*\.\s*(\w+)/g)].map((m) => m[1]),
        ),
      ];
      // An empty list means a helper hides the operations, so it is not additive.
      const review =
        operations.length === 0 ||
        operations.some((operation) => !additive.has(operation)) ||
        /\bRls\./.test(up);
      return { name, operations, review };
    });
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
  const risk =
    migrations.length === 0
      ? "None. No new migrations."
      : flagged.length === 0
        ? "Low. Additive operations only."
        : `**Read before approving.** ${flagged.length} of ${migrations.length} migrations go beyond additive operations.`;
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
    "",
    "### Rollback",
    "",
    "- The serving runtime passed its own journeys on the new schema, so an application-only fault can return to it.",
    "- An uncertain migration, or a failed invariant or isolation check, rules that out. Stop and inspect.",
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
    const changed = git(
      "diff",
      "--no-renames",
      "--name-status",
      ...range,
      "--",
      folder,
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
        migrations: migrationRisk(
          changed
            .split("\n")
            .filter(Boolean)
            .map((line) => {
              const [status, path] = line.split("\t");
              return { status, path };
            }),
          (path) => git("show", candidate.commit + ":" + path),
        ),
        rehearsal: JSON.parse(readFileSync(process.argv[2], "utf8")),
        server:
          process.env.GITHUB_SERVER_URL + "/" + process.env.GITHUB_REPOSITORY,
      }),
    );
  } catch (error) {
    console.error("::error::" + error.message.split("\n")[0]);
    process.exitCode = 1;
  }
}
