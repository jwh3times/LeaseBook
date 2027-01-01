#!/usr/bin/env node
// Stamps CHANGELOG.md for `Scheme: stamp-on-tag`. The tag workflow runs it on every push to main,
// in a full clone (fetch-depth: 0), with a git identity configured.
//
//   node scripts/stamp-changelog.mjs [--dry-run] [--notes-dir <dir>]
//
// From the tip it walks main's first-parent history back to the newest commit a three-part tag
// points at, skipping earlier stamp commits, and takes each untagged merge oldest first:
//
// - its section holds the `changelog.d/` fragments that merge added, merged by category, or,
//   when it added none (a bot's PR, a docs-only change), one `### Changed` bullet from its PR
//   title, with its dependency names and technical words in code spans (`inertTitle`), since no
//   check reads the `[skip ci]` stamp commit before the next pull request's linters do;
// - its version is next-version.mjs's computation over the version file at that merge and the tags
//   so far, and its date is the merge's.
//
// It writes the new sections below `## [Unreleased]`, newest first, keeping a link footer current,
// deletes the fragments it used, and makes one commit, `chore(release): v<x.y.z>[, ...] [skip ci]`
// with a `Stamped-by: stamp-changelog` trailer. It tags each merge commit, not the stamp commit, so
// a tag is exactly the code that merge deployed. With --notes-dir it writes each section's body to
// `<dir>/v<x.y.z>.md` for the release notes. It prints one `v<x.y.z> <merge sha>` line per tag.
// --dry-run prints the sections and changes nothing.
//
// It pushes nothing. The workflow pushes the stamp commit and the tags together:
//
//   git push --atomic origin HEAD:main <each tag>
//
// with a token whose app may bypass the main ruleset; `GITHUB_TOKEN` cannot, and `[skip ci]` keeps
// the app's push from starting workflows. Give the job a `concurrency` group that never cancels, so
// runs take turns. A push rejected as non-fast-forward means another merge landed meanwhile; its
// own run starts from the new tip and stamps both, so the workflow stops without failing. Any
// other rejection (a tag that already exists, a ruleset refusal) fails the run.
//
// Every first-parent commit is one release, so the repository merges with merge commits or squash
// merges, never rebase merging, and nobody pushes several commits straight to main. A malformed
// fragment (one merged past the changelog check) never blocks a run: its lines are released under
// `### Changed` with a warning. On moving to this scheme, the newest three-part tag must be on the
// last merge before the move, or every merge since that tag is released on the first run.
//
// This repository holds the canonical copy (jwh3times/skills); every consumer carries it unchanged.

import { spawnSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  CATEGORY_ORDER,
  currentChangelog,
  documentedVersions,
  isFragmentPath,
  parseFragment,
} from "./check-changelog.mjs";
import {
  computeNextVersion,
  localTag,
  parseDeclaredVersion,
  refreshTags,
  releaseScope,
  repositoryRoot,
  versionFilePath,
} from "./next-version.mjs";

const CHANGELOG = "CHANGELOG.md";
export const TRAILER = "Stamped-by: stamp-changelog";

export function parseArgs(argv) {
  const options = { dryRun: false, notesDir: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--dry-run") {
      options.dryRun = true;
    } else if (argument === "--baseline" || argument === "--dependency-merge") {
      const sha = argv[++index];
      if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) throw new Error(`${argument} needs a full commit SHA.`);
      if (argument === "--baseline") options.baseline = sha;
      else (options.dependencies ??= new Set()).add(sha);
    } else if (argument === "--notes-dir") {
      const value = argv[index + 1];
      if (!value) throw new Error("--notes-dir requires a value.");
      options.notesDir = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

const STAMP_SUBJECT = /^chore\(release\): (?:[a-z0-9-]+\/)?v\d+\.\d+\.\d+(?:, (?:[a-z0-9-]+\/)?v\d+\.\d+\.\d+)* \[skip ci\]$/;

// A stamp commit has this script's subject and ends in its trailer. A squash commit that merely
// quotes a stamp commit's message in its body is neither.
export function isStampCommit(message) {
  const lines = message.replace(/\r\n?/g, "\n").trim().split("\n");
  return STAMP_SUBJECT.test(lines[0].trim()) && lines.at(-1).trim() === TRAILER;
}

// A fragment that fails to parse (merged past the changelog check) still releases: its entry lines
// go under `### Changed`, so one bad file never blocks every later merge. A later PR can tidy the
// stamped section, whose body the check lets a branch edit.
export function salvageFragment(text) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => line.trim() !== "" && !/^#{1,6}\s/.test(line));
  return lines.length > 0 ? new Map([["Changed", lines]]) : null;
}

// The entry for a merge that added no fragment, from its PR title: GitHub's merge commit names the
// PR in its subject and carries the title as its body; a squash merge's subject is the title
// followed by `(#N)`. The title goes through `inertTitle`, because the stamp commit is `[skip ci]`:
// no check reads this line before every later pull request's linters do.
export function prTitleEntry(message) {
  const [subject = "", ...rest] = message.replace(/\r\n?/g, "\n").trim().split("\n");
  const merge = /^Merge pull request #(\d+) from \S+/.exec(subject);
  if (merge) {
    const title = rest.find((line) => line.trim() !== "")?.trim();
    return title ? `- ${inertTitle(title)} (#${merge[1]})` : `- ${subject} (#${merge[1]})`;
  }
  const squash = /^(.*?)\s*(\(#\d+\))$/.exec(subject.trim());
  return squash ? `- ${inertTitle(squash[1])} ${squash[2]}` : `- ${inertTitle(subject.trim())}`;
}

// A word that only a dictionary of package names knows, or that Markdown would read as markup:
// a path, a scoped package, a dotted name or version, or anything holding a Markdown character.
// `#` is not one: mid-line it is no markup, and `#123` should stay a link to its issue.
const TECHNICAL = /[/@_*<>[\]|\\~$^{}=+]|\w\.\w/;
// The words Dependabot's titles put a dependency or group name after, lowercased.
const NAMES_FOLLOW = new Set(["bump", "bumps", "update", "updates"]);

// A PR title made safe for a changelog line: each dependency name Dependabot's title shapes put
// after "Bump" or "Update" (or "Bump the ... group"), and each technical word, goes in a code span,
// which spell checkers and Markdown formatters leave alone. Existing code spans are kept; prose
// is untouched. A title with an unmatched backtick is left as it is.
export function inertTitle(title) {
  if ((title.match(/`/g) ?? []).length % 2 !== 0) return title;
  const parts = title.split(/(`[^`]*`)/);
  let previous = [];
  return parts
    .map((part, index) => {
      if (index % 2 === 1) {
        previous = ["`"];
        return part;
      }
      return part.replace(/\S+/g, (word) => {
        const [, open, core, close] = /^([("']*)(.*?)([)"',.;:!?]*)$/.exec(word);
        const last = previous.at(-1);
        const named = core !== "" && (NAMES_FOLLOW.has(last) || (last === "the" && NAMES_FOLLOW.has(previous.at(-2))));
        previous = [...previous.slice(-1), core.toLowerCase()];
        if (core === "" || core.toLowerCase() === "the") return word;
        return named || TECHNICAL.test(core) ? `${open}\`${core}\`${close}` : word;
      });
    })
    .join("");
}

// Merges parsed fragments' categories into one, Keep a Changelog's order first.
export function mergeCategories(parsed) {
  const merged = new Map();
  for (const categories of parsed) {
    for (const [name, lines] of categories) {
      if (!merged.has(name)) merged.set(name, []);
      merged.get(name).push(...lines);
    }
  }
  const rank = (name) => {
    const at = CATEGORY_ORDER.indexOf(name);
    return at === -1 ? CATEGORY_ORDER.length : at;
  };
  return new Map([...merged].sort(([a], [b]) => rank(a) - rank(b)));
}

export function renderBody(categories) {
  return [...categories]
    .map(([name, lines]) => `### ${name}\n\n${lines.join("\n")}`)
    .join("\n\n");
}

export function renderSection({ version, date, categories }) {
  return `## [${version}] - ${date}\n\n${renderBody(categories)}\n`;
}

// Inserts sections (newest first, each ending in a newline) after the `## [Unreleased]` block, or
// before the first version section when there is no Unreleased heading.
export function insertSections(changelog, sections) {
  const eol = changelog.includes("\r\n") ? "\r\n" : "\n";
  const lines = changelog.replace(/\r\n?/g, "\n").split("\n");
  const unreleased = lines.findIndex((line) => /^## \[Unreleased\]/.test(line));
  const from = unreleased === -1 ? 0 : unreleased + 1;
  let at = lines.findIndex((line, index) => index >= from && /^## /.test(line));
  if (at === -1) {
    at = lines.findIndex((line, index) => index >= from && /^\[[^\]]+\]: \S/.test(line));
  }
  if (at === -1) at = lines.length;

  const before = lines.slice(0, at);
  while (before.length > 0 && before.at(-1).trim() === "") before.pop();
  const after = lines.slice(at);
  const block = sections.map((section) => section.trimEnd()).join("\n\n");
  const text = [before.join("\n"), block, after.join("\n")]
    .filter((part) => part !== "")
    .join("\n\n");
  const ending = changelog.endsWith("\n") || changelog === "" ? "\n" : "";
  return `${text.trimEnd()}${ending}`.replace(/\n/g, eol);
}

// Moves a link footer's `[Unreleased]` comparison to the newest version and adds a comparison link
// for each new one. A file with no `[Unreleased]` link has no footer to keep.
export function updateFooter(changelog, versionsOldestFirst, namespace = "") {
  const eol = changelog.includes("\r\n") ? "\r\n" : "\n";
  const text = changelog.replace(/\r\n?/g, "\n");
  const link = /^\[Unreleased\]: (\S*)\/compare\/([a-z0-9-]+\/)?v(\d+\.\d+\.\d+)\.\.\.HEAD[ \t]*$/m.exec(text);
  if (!link || (link[2] ?? "") !== namespace || versionsOldestFirst.length === 0) return changelog;
  const [, url, , previous] = link;
  const added = [];
  let from = previous;
  for (const version of versionsOldestFirst) {
    added.unshift(`[${version}]: ${url}/compare/${namespace}v${from}...${namespace}v${version}`);
    from = version;
  }
  const replaced = text.replace(
    link[0],
    [`[Unreleased]: ${url}/compare/${namespace}v${from}...HEAD`, ...added].join("\n"),
  );
  return replaced.replace(/\n/g, eol);
}

// Fragment names are passed back to git, so pathspecs are literal (a `[ab]` or `*` in a name
// matches only itself), and paths print unquoted.
function git(root, args, options = {}) {
  const flags = ["--literal-pathspecs", "-c", "core.quotePath=false", "-C", root];
  const result = spawnSync("git", [...flags, ...args], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.status !== 0) {
    const reason = (result.stderr || result.error || "").toString().trim();
    throw new Error(`git ${args.join(" ")} failed: ${reason}`);
  }
  return result.stdout ?? "";
}

// Commits that three-part tags point at, peeled, and every tag name.
function readTags(root, namespace) {
  const tagged = new Set();
  const names = [];
  const refs = git(root, [
    "for-each-ref",
    "refs/tags",
    "--format=%(refname:short)%09%(objectname)%09%(*objectname)",
  ]);
  for (const line of refs.split(/\r?\n/).filter(Boolean)) {
    const [ref, object, peeled] = line.split("\t");
    const name = localTag(ref, namespace);
    if (name === null) continue;
    names.push(name);
    if (/^v\d+\.\d+\.\d+$/.test(name)) tagged.add(peeled || object);
  }
  return { tagged, names };
}

// The untagged first-parent commits since the newest tagged one, oldest first, without stamp
// commits.
export function untaggedMerges(root, tagged) {
  const pending = [];
  const history = git(root, ["rev-list", "--first-parent", "HEAD"]).split(/\r?\n/).filter(Boolean);
  for (const sha of history) {
    if (tagged.has(sha)) return pending.reverse();
    const message = git(root, ["log", "-1", "--format=%B", sha]);
    if (!isStampCommit(message)) pending.push({ sha, message });
  }
  throw new Error(
    "No three-part tag on main's first-parent history. Tag the last release before switching to " +
      "stamp-on-tag.",
  );
}

function fragmentsAdded(root, sha, prefix) {
  const parents = git(root, ["log", "-1", "--format=%P", sha]).trim().split(/\s+/).filter(Boolean);
  if (parents.length === 0) return [];
  const args = ["diff", "--name-only", "-z", "--no-renames", "--diff-filter=A", parents[0], sha];
  return git(root, [...args, "--", prefix + "changelog.d"])
    .split("\0")
    .filter((file) => isFragmentPath(file.slice(prefix.length)))
    .sort();
}

// The caller verifies bot identity and affected products. For npm workspaces also
// exclude development-only changes, even when npm rewrites the shared lock.
function runtimeSnapshot(root, ref, file) {
  if (!git(root, ["ls-tree", ref, "--", file])) return {};
  const data = JSON.parse(git(root, ["show", `${ref}:${file}`]));
  if (file.endsWith("package-lock.json")) {
    if (!data.packages) throw new Error(`Review dependency impact: ${file} needs npm lockfile v2 or newer.`);
    return Object.fromEntries(Object.entries(data.packages).filter(([key, entry]) =>
      /(^|\/)node_modules\//.test(key) && !entry.dev && !entry.link
    ));
  }
  const fields = ["dependencies", "optionalDependencies", "peerDependencies", "overrides"];
  return Object.fromEntries(fields.filter((key) => data[key]).map((key) => [key, data[key]]));
}

function dependencyMerge(root, sha, dependencies, { prefix, workspace }) {
  if (!dependencies.has(sha)) return false;
  const parent = `${sha}^1`;
  if (!workspace) {
    return git(root, ["diff", "--name-only", parent, sha, "--", prefix]) !== "";
  }
  const files = ["package.json", "package-lock.json", prefix + "package.json", prefix + "package-lock.json"];
  return files.some((file) =>
    !isDeepStrictEqual(runtimeSnapshot(root, parent, file), runtimeSnapshot(root, sha, file))
  );
}

export function plan(root, scope = releaseScope(root, []), { baseline, dependencies = new Set() } = {}) {
  const { prefix, namespace, dir } = scope;
  const { tagged, names } = readTags(root, namespace);
  if (baseline) {
    if (!prefix) throw new Error("--baseline requires --product.");
    if (!tagged.size) tagged.add(baseline);
  }
  const versionFile = prefix + versionFilePath(dir);
  const tags = [...names];
  const releases = [];
  for (const { sha, message } of untaggedMerges(root, tagged)) {
    const files = fragmentsAdded(root, sha, prefix);
    if (prefix && !files.length && !dependencyMerge(root, sha, dependencies, scope)) continue;
    const parsed = files.flatMap((file) => {
      const text = git(root, ["show", `${sha}:${file}`]);
      const { categories, errors } = parseFragment(text);
      if (errors.length === 0) return [categories];
      console.error(
        `::warning file=${file}::${file} at ${sha.slice(0, 12)} is malformed ` +
          `(${errors.join(" ")}); its lines are released under ### Changed.`,
      );
      return [salvageFragment(text)].filter(Boolean);
    });
    const categories =
      parsed.length > 0 ? mergeCategories(parsed) : new Map([["Changed", [prTitleEntry(message)]]]);
    const atMerge = git(root, ["show", `${sha}:${versionFile}`]);
    const declared = parseDeclaredVersion(versionFile, atMerge);
    const version = computeNextVersion(declared, tags);
    tags.push(`v${version}`);
    const date = git(root, ["log", "-1", "--format=%cs", sha]).trim();
    releases.push({ sha, version, date, categories, files });
  }
  return releases;
}

function prepare(root, scope, options) {
  const releases = plan(root, scope, options);
  if (!releases.length) return null;

  const changelogPath = scope.prefix + CHANGELOG;
  const file = path.join(root, changelogPath);
  const changelog = readFileSync(file, "utf8");
  const sections = releases.map(renderSection).reverse();
  const current = currentChangelog(changelog, scope.prefix);
  const known = new Set(documentedVersions(current));
  const clash = releases.find(({ version }) => known.has(version));
  if (clash) throw new Error(`CHANGELOG.md already has a [${clash.version}] section.`);

  const inserted = insertSections(changelog, sections);
  const stamped = updateFooter(
    inserted,
    releases.map(({ version }) => version),
    scope.namespace,
  );
  if (stamped === inserted && /^\[Unreleased\]:/m.test(changelog)) {
    console.error(
      "::warning file=CHANGELOG.md::The [Unreleased] link does not compare v<x.y.z>...HEAD, so " +
        "the link footer was left as it was.",
    );
  }
  return { scope, releases, changelogPath, stamped, sections };
}

function stage(root, { releases, changelogPath, stamped }) {
  writeFileSync(path.join(root, changelogPath), stamped);

  // With no paths, `git ls-files --` lists every file: only ask about fragments actually used.
  const used = [...new Set(releases.flatMap(({ files }) => files))];
  const present = used.length > 0 ? git(root, ["ls-files", "-z", "--", ...used]).split("\0") : [];
  const stale = present.filter((file) => used.includes(file));
  if (stale.length > 0) git(root, ["rm", "-q", "--", ...stale]);
  git(root, ["add", "--", changelogPath]);

}

function requests(root, argv) {
  const groups = [[]];
  for (const arg of argv) {
    if (arg === "--product" && groups.at(-1).includes(arg)) groups.push([]);
    groups.at(-1).push(arg);
  }
  const seen = new Set();
  return groups.map((group) => {
    const scope = releaseScope(root, group);
    if (seen.has(scope.namespace)) throw new Error("Duplicate --product.");
    seen.add(scope.namespace);
    return { scope, options: parseArgs(scope.args) };
  });
}

export function main(argv, root = repositoryRoot) {
  const jobs = requests(root, argv);
  const directories = jobs.map(({ options }) => options.notesDir).filter(Boolean);
  if (directories.length > 1) throw new Error("Supply --notes-dir once for the batch.");
  const [notesDir] = directories;
  refreshTags(root);
  const batches = jobs.map(({ scope, options }) => prepare(root, scope, options)).filter(Boolean);
  if (!batches.length) {
    console.error("stamp-changelog: nothing to stamp.");
    return 0;
  }
  const releases = batches.flatMap(({ scope, releases }) =>
    releases.map((release) => ({ ...release, tag: `${scope.namespace}v${release.version}` }))
  );
  if (jobs.some(({ options }) => options.dryRun)) {
    for (const { sha, tag } of releases) console.log(`${tag} ${sha}`);
    for (const { sections } of batches) console.log(`\n${sections.join("\n")}`);
    return 0;
  }
  for (const batch of batches) stage(root, batch);
  const versions = releases.map(({ tag }) => tag).join(", ");
  git(root, ["commit", "-q", "-m", `chore(release): ${versions} [skip ci]`, "-m", TRAILER]);

  for (const release of releases) {
    const { tag } = release;
    git(root, ["tag", "-a", tag, release.sha, "-m", `Release ${tag}`]);
    if (notesDir) {
      const notesFile = path.join(notesDir, `${tag}.md`);
      mkdirSync(path.dirname(notesFile), { recursive: true });
      const notes = `${renderBody(release.categories)}\n`;
      writeFileSync(notesFile, notes);
    }
    console.log(`${tag} ${release.sha}`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`stamp-changelog: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
