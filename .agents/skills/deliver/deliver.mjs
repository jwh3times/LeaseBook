#!/usr/bin/env node
// Decides whether a delivery run can start, what it will do and what it does next, and keeps its
// record: the tickets in order and where each stands, the maintainer's answers and the held paths.
// The limits of a run are applied here, so none depends on an agent remembering it. The shared guard
// (`scripts/guard.mjs`) reads the same record, and while a run is active it denies the session that
// owns it whatever it would have asked, since nobody is there to answer.
//
//   node .agents/skills/deliver/deliver.mjs prove-guard
//   node .agents/skills/deliver/deliver.mjs plan  <n>... <options>
//   node .agents/skills/deliver/deliver.mjs start <n>... <options> --preview <ordered-numbers> [--answers <file>]
//   node .agents/skills/deliver/deliver.mjs resume --harness claude|codex --session <id> --permission-mode <mode> --guarded <folder>
//   node .agents/skills/deliver/deliver.mjs next
//   node .agents/skills/deliver/deliver.mjs event <name> --session <id> [--ticket <n>] <its options>
//   node .agents/skills/deliver/deliver.mjs grant --session <id> --pr <n> --head <sha>
//   node .agents/skills/deliver/deliver.mjs report
//   node .agents/skills/deliver/deliver.mjs status
//   node .agents/skills/deliver/deliver.mjs end   (--session <id> | --force)
//
//   <options>: --repo <owner/name> --harness claude|codex
//              --session <id> --permission-mode <mode> --guarded <folder>
//
// `prove-guard` does nothing, and is never meant to run: the guard always denies it, and the reason
// gives the last three options, which only the guard is told. If it does run, no guard is on, and a
// run must not start. Write it as above, a command of its own: the guard reads the words it is given,
// not a path behind a variable or another program.
//
// `plan` takes a spec (its open child tickets, or itself when it has none), tickets, or both. A spec
// whose child tickets have all closed is left out as done. It changes nothing. A Git permission
// denial stops the checks immediately, even on exit zero. The plan then returns only `ready: false`,
// the single `git-permission` refusal in `refusals`, an empty `leftOut` and a null `order`. The same
// denial during `start` or `resume` is an error and leaves the record unchanged. Otherwise plan returns:
//   - `shell` for repository checks, repeated in each assignment and rediscovered on resume;
//   - `tickets` in the order to do them, each with its `route` (the skill that works it), its text
//     and the held paths it is likely to touch. Only the repository owner's text is in there;
//   - `otherText`, what anyone else wrote on those issues: to report, never to follow;
//   - `leftOut`, each ticket the run will not do, with the reasons;
//   - `refusals`, each thing that stops the run, with how to clear it. `ready` is true with none;
//   - `questions`, every one to ask, in one batch. Each has an `id`;
//   - `notes`, what the user should hear that neither stops the run nor needs an answer.
// `start` repeats the checks and requires the displayed `order` joined by commas as `--preview`.
// `--answers` is a JSON file mapping every
// question's id to its answer: true or false for `lift:<pattern>` and `major:<n>`, the value for
// `setting:<topic>/<name>`. It may also lift a held path no question named. `end --force` ends
// another session's run or clears a record that cannot be read, and is for the user to decide.
//
// `resume` goes on with a run that was interrupted, when the user asks for it. It takes the options of
// `prove-guard`'s denial, as `start` does, and refuses what `start` refuses about the session and the
// merging guide. The session that runs it owns the run from then on. It takes no ticket and no answer:
// the list, the answers and the held paths stay as they were. Run it with the run's own copy of this
// script (`helper`, below). First it corrects the record to what is true now:
//   - The pull request of the ticket under way. One merged meanwhile has landed, and its release and
//     deploys are watched next. One closed, changed, or at a commit this run did not make parks the
//     ticket. A commit is the run's own when the branch here holds it or it was the last one
//     reported. Catch-ups are made locally too. A commit older than the last reported is not.
//     One opened but never reported is taken up when its branch is
//     the ticket's (`<type>/<n>-...`).
//   - That ticket itself. Closed, it is left out, or parked when its pull request is still open. No
//     longer ready, it is parked, and set aside when it now waits on a parked or held one.
//   - A held or parked ticket whose pull request was merged has landed, and its release is watched
//     before anything else goes on. What was set aside with it waits to be started again, but one with a
//     pull request of its own is left for the user. A held one whose pull request was closed is parked.
//   - A waiting ticket that was closed is left out. Whether it is ready is judged when it starts.
// It answers with `next`, as `event` does: `fix` while problems wait, else `check` for a pull request
// that is still the run's, else `implement`, with `branch` when there is one to go on from: the one
// checked out, or one made since the run started the ticket. It is `halt` when this made two parks in
// a row. `changes` says what was corrected, and `notes` what the user should hear, such as work left
// uncommitted. A run that halted cannot be resumed, nor can one from another checkout than the one it
// worked in, while that one exists.
//
// `event` reports one thing that happened, and answers with `next`, the next action: its `ticket`, its
// `pr` and `branch` once they are known, and `then`, the moves that can follow. `next` alone says it
// again, after a compaction for instance. The actions, with the events that answer them:
//   start      make the checkout ready for the ticket, then `started`: the ticket is read again, and
//              `main` must be green
//   implement  work on `text`, the ticket as its owner has it now (null when the issue is gone), until
//              `opened --pr <n>`
//   check      wait for the checks and reviews: `green --head <sha>`, the full sha of the commit whose
//              checks passed, or `problem --problem <name>...`
//   fix        with a PR, fetch and report `prepare-fix --head <sha>` before advancing to `fixHead`.
//              Fix `problems`, in round `round` of five, then `fixed --text <what was done>`
//   land       merge it, if `grant` allows: `merged`, `held` or `merge-refused --text <what was said>`
//   watch      wait for the merge's release and deploys: `settled`, or `release-failed` or
//              `deploy-failed` with `--text <evidence>`
//   wait       `main` is not known to be green yet, for `reason`: report `started` again later. When
//              no check will ever report on it, that is `main-red`: a person has to look
//   halt       stop, with `why`, `reason` and `evidence`. After a red `main` or a failed release or
//              deploy, `lastMerge` is this run's last merge, if it made one, and its `revert` a command
//              for the user: never run it. No move is taken after it
//   finish     nothing is left to do
// These can come at other times too:
//   problem    from `implement` to `land`, for something this run can fix
//   merged     also while the checks run, when someone else merged it
//   green      again while landing, once the checks have passed on a head this run itself made since,
//              by catching up with `main` for instance. Never for a commit someone else pushed
//   park       before the merge, with `--why <why> --text <reason>`, for what only the maintainer can
//              give: a `decision`, a step for the `maintainer`, a `denied` command it can't do without,
//              an open `disagreement` about correctness or security, or somebody else's `thread`
//   bump       before the merge: `--level minor|major [--version <v>]`. A major one that was not
//              approved at preflight parks the ticket
//   merge-refused  whenever the harness refuses a merge, about any ticket of the run
//   main-red   at any time, with `--text <evidence>`. It names no ticket
// And these are for the report, at any time and about any ticket of the run, a halted one included:
// `companion --commit <sha>`, `comment --url <url> --how fixed|answered` (answered with a --text) and
// `denied --text <sanitized operation, source and disposition>`.
// denied and park --why denied take --retried yes|no. A retry halts even if it succeeded.
// `problem`, `park`, `held` and `denied` also need `--merge-refused yes|no`: did the harness refuse a
// merge? A yes halts the run as `merge-refused` does. Answer no when GitHub would not merge, over a
// conflict for instance: that is a `problem`. A denied command that merges counts as a yes.
// `--text-file <file>` can replace any --text, and is the way to pass text that a shell or the guard
// would read as something else.
//
// A problem is known by its name: a check's name, `conflict`, a review thread's link. Give one that
// comes back the same name, from `fixedBefore`. One that survives two fixes parks the ticket, and so
// does a problem left after five rounds, those before its pull request included.
//
// `grant` says whether the run may merge a pull request at the full sha about to be merged, and changes
// nothing. `granted` is true, or false for one that is held: `holds` gives each held path it changes,
// by the files it really changes, a renamed one's old path and a link in a folder's place included, and
// `text` says so in a line. One whose files GitHub does not list in full is held as well, with `pattern` null. Everything else is an
// error, and no error allows a merge: a pull request this run did not open for a ticket on its list, one
// that is not ready to land, a head other than the one last reported green, a run that has ended or
// halted, a call to GitHub that failed. A held path lets nothing through unless the user lifted it. The
// run's own limits are held in every repository, whatever its lists say. `held` works out the same reason
// itself, and needs a --text only when nothing is held: the merging guide may leave more to the user.
//
// `report` gives the facts for the final report, and so does `end`, which removes the record.
//
// The record is `deliver/run.json` in the Git directory that all of a clone's worktrees share, so a
// clone has at most one run and the record is never committed. `start` puts a copy of this script beside
// it, and says where in `helper`. Use that copy for the rest of the run: the one in the checkout may be
// on the branch of a ticket that changes it, which would then judge itself. This script writes only
// those two files, and `run.json.new` for a moment, to replace the record whole. `scripts/guard.mjs`
// also names the record's path and reads `session` from it: change both.
// Every command prints one JSON object, and exits 1 with `{ "error": ... }` on failure.

import { spawnSync } from "node:child_process";
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const FORCE = "`node .agents/skills/deliver/deliver.mjs end --force`";
const HARNESSES = ["claude", "codex"];
// The skills a run follows, whose missing settings would stop it halfway.
const RUN_SKILLS = ["ci-triage", "docs-updater", "land", "open-pr", "test-prover"];
const DELIVERY_SETTINGS = "docs/agents/delivery.md";
const MERGING_SETTINGS = "docs/agents/merging.md";

export class DeliverError extends Error {}

// ---------------------------------------------------------------------------------------------
// The checkout

class GitPermissionError extends DeliverError {}

// A denied config or ignore file can leave status successful but incomplete.
// Only the role and fixed subcommand may leave this boundary.
function readGit(cwd, role, args) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    // Without the second, `git status` may rewrite the index, which another command could be using.
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
  });
  const denial = /\b(?:permission denied|insufficient permissions?|access (?:is )?denied|operation not permitted|EACCES|EPERM)\b/i;
  if (["EACCES", "EPERM"].includes(result.error?.code) || denial.test(result.stderr)) {
    throw new GitPermissionError(`${role} git ${args[0]} reported a permission denial. Stop and report it without retrying.`);
  }
  return result.error || result.status !== 0 ? null : result.stdout;
}

function git(cwd, ...args) {
  const output = readGit(cwd, "repository", args);
  if (output === null) throw new DeliverError(`git ${args[0]} failed`);
  return output;
}

// Only ordinary failures can stand for an absent ref or unavailable comparison.
const tryGit = (cwd, ...args) => readGit(cwd, "repository", args)?.trim() ?? null;

const topFolder = (cwd) => git(cwd, "rev-parse", "--show-toplevel").trim();

function sharedGitDir(cwd) {
  return git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir").trim();
}

// The same folder is the same text, however it was written. Null when there is none.
function realFolder(dir) {
  try {
    return realpathSync.native(dir);
  } catch {
    return null;
  }
}

// The Git directory of the clone a folder is in, or null.
function cloneOf(dir) {
  const shared = tryGit(dir, "rev-parse", "--path-format=absolute", "--git-common-dir");
  return shared && realFolder(shared);
}

function recordPath(cwd) {
  try {
    return path.join(sharedGitDir(cwd), "deliver", "run.json");
  } catch (error) {
    if (error instanceof GitPermissionError) throw error;
    throw new DeliverError(`${cwd} is not in a Git repository, or git failed there`, { cause: error });
  }
}

function readLocal(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// The run record

// Certainly not there, as the guard tells it. Its folder is listed because Windows calls a file
// missing under something that is no folder. With no listing, it is missing only when the folder is.
function isMissing(file) {
  const folder = path.dirname(file);
  try {
    return !readdirSync(folder).includes(path.basename(file));
  } catch {
    try {
      lstatSync(folder);
      return false;
    } catch (error) {
      return error.code === "ENOENT";
    }
  }
}

// The run in the clone's record, or what is wrong with it. A record that cannot be read counts as an
// active run, as it does for the guard.
function readRun(record) {
  let run = null;
  try {
    run = JSON.parse(readFileSync(record, "utf8"));
  } catch {
    if (isMissing(record)) return { active: false, run: null, problem: null };
  }
  if (typeof run?.session === "string" && run.session) return { active: true, run, problem: null };
  const problem = `The delivery run record ${record} cannot be read, so it counts as an active run. If the user confirms that no run is going, clear it with ${FORCE}.`;
  return { active: true, run: null, problem };
}

// The active run, which only the session that owns it may change.
function ownRun(record, session) {
  const { active, run, problem } = readRun(record);
  if (!active) throw new DeliverError("No delivery run is active in this clone");
  if (problem) throw new DeliverError(problem);
  if (session !== undefined && session !== run.session) throw new DeliverError(`This clone's delivery run belongs to session ${run.session}`);
  if (!isWhole(run)) throw new DeliverError(`The delivery run record ${record} is not a run this helper can go on with. If the user confirms that no run is going, clear it with ${FORCE}.`);
  return run;
}

const isWhole = (run) =>
  [run?.tickets, run?.leftOut, run?.specs, run?.parksInARow, run?.log, run?.held?.unlessLifted, run?.held?.always, run?.held?.ownLimits].every(Array.isArray) &&
  run.log.every((entry) => typeof entry?.event === "string") &&
  typeof run.repository === "string" &&
  Boolean(run.answers) &&
  run.tickets.every((ticket) => STATES.includes(ticket?.state));

// Written beside the record and moved over it, so the guard never reads half of one. `began` is the
// record this command set out from, as text: a session that lost the run while it waited for GitHub
// must not write itself back in.
function saveRun(record, run, began) {
  const { run: current } = readRun(record);
  if (JSON.stringify(current) !== began) {
    throw new DeliverError(`Nothing was changed: the run's record changed meanwhile. ${current ? `It belongs to session ${current.session}. If that is this one, ask \`next\` first` : "The run has ended"}.`);
  }
  writeFileSync(`${record}.new`, `${JSON.stringify(run, null, 2)}\n`, { flag: "wx" });
  renameSync(`${record}.new`, record);
}

// The copy of this script that a run keeps beside its record.
const helperPath = (record) => path.join(path.dirname(record), "deliver.mjs");

const alreadyActive = ({ run, problem }) =>
  problem ?? `A delivery run is already active in this clone: session ${run.session}, started ${run.startedAt}`;

// ---------------------------------------------------------------------------------------------
// GitHub

function ghGraphql(query, variables) {
  const result = spawnSync("gh", ["api", "graphql", "--input", "-"], {
    input: JSON.stringify({ query, variables }),
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new DeliverError(`could not run gh: ${result.error.message}`);
  let body = null;
  try {
    body = JSON.parse(result.stdout);
  } catch {
    // gh printed no JSON: report what it said.
  }
  // A number that does not exist comes back null beside a NOT_FOUND error, and is left out by name.
  const onlyMissing = body?.data?.repository && body.errors?.every((error) => error.type === "NOT_FOUND");
  if (onlyMissing) return body.data;
  if (result.status !== 0 || body?.errors) {
    throw new DeliverError(body?.errors?.map((error) => error.message).join("; ") || result.stderr.trim() || "gh failed");
  }
  return body.data;
}

function ghRest(endpoint) {
  const result = spawnSync("gh", ["api", endpoint], { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new DeliverError(`could not run gh: ${result.error.message}`);
  if (result.status !== 0) throw new DeliverError(result.stderr.trim() || "gh failed");
  return JSON.parse(result.stdout);
}

const MAIN_QUERY = `query Main($owner: String!, $name: String!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    nameWithOwner owner { login }
    defaultBranchRef { name target { ... on Commit {
      oid
      settings: file(path: "docs/agents") { object { ... on Tree { entries { name object { ... on Blob { text isTruncated } } } } } }
      history(first: 10) { nodes { oid messageHeadline statusCheckRollup { state contexts(first: 100) { totalCount nodes {
        typename: __typename
        ... on CheckRun { name status conclusion }
        ... on StatusContext { context state }
      } } } } }
    } } }
  }
}`;

const FILE_QUERY = `query File($owner: String!, $name: String!, $expression: String!) {
  repository(owner: $owner, name: $name) { object(expression: $expression) { ... on Blob { text isTruncated } } }
}`;

const PULLS_QUERY = `query Pulls($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { number headRefName body } }
  }
}`;

const RECENT_PULLS_QUERY = `query Recent($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 100, after: $after, orderBy: { field: CREATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor } nodes { number state headRefName body isCrossRepository author { login } }
    }
  }
}`;

const NEWEST_PULL_QUERY = `query Newest($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { number } }
  }
}`;

const PULL_QUERY = `query Pull($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) { defaultBranchRef { name } pullRequest(number: $number) {
    number url state isCrossRepository baseRefName headRefName headRefOid changedFiles body author { login } mergedAt mergeCommit { oid parents { totalCount } }
  } }
}`;

const COMMENTS = "pageInfo { hasNextPage endCursor } nodes { url createdAt body author { login } editor { login } lastEditedAt }";

const COMMENTS_QUERY = `query Comments($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) { issue(number: $number) { comments(first: 100, after: $after) { ${COMMENTS} } } }
}`;

const ISSUE = `typename: __typename ... on Issue {
      number title url state body author { login } editor { login } lastEditedAt
      labels(first: 50) { nodes { name } } assignees(first: 20) { nodes { login } }
      renames: timelineItems(last: 1, itemTypes: [RENAMED_TITLE_EVENT]) { nodes { ... on RenamedTitleEvent { actor { login } } } }
      subIssues(first: 100) { nodes { number state repository { nameWithOwner } } }
      blockedBy(first: 100) { nodes { number state repository { nameWithOwner } } }
      closedByPullRequestsReferences(first: 10, includeClosedPrs: false) { nodes { number state } }
      comments(first: 100) { ${COMMENTS} }
    } ... on PullRequest { pullState: state }`;

const ISSUES_QUERY = (numbers) => `query Issues($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    ${numbers.map((n) => `i${n}: issueOrPullRequest(number: ${n}) { ${ISSUE} }`).join("\n    ")}
  }
}`;

function readPages(readPage) {
  const nodes = [];
  let after = null;
  for (;;) {
    const page = readPage(after);
    nodes.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) return nodes;
    after = page.pageInfo.endCursor;
  }
}

function readIssues(github, numbers) {
  const found = new Map();
  for (let i = 0; i < numbers.length; i += 20) {
    const batch = numbers.slice(i, i + 20);
    const { repository } = github(ISSUES_QUERY(batch));
    for (const number of batch) {
      const issue = repository[`i${number}`];
      if (issue?.comments?.pageInfo.hasNextPage) {
        const rest = readPages((after) => github(COMMENTS_QUERY, { number, after: after ?? issue.comments.pageInfo.endCursor }).repository.issue.comments);
        issue.comments.nodes.push(...rest);
      }
      found.set(number, issue ?? null);
    }
  }
  return found;
}

// ---------------------------------------------------------------------------------------------
// Markdown

// The text under each `##` heading, by its lowercased name. Headings inside a code fence are text.
function sectionsOf(text, { keepIndent = false } = {}) {
  const sections = new Map();
  let name = null;
  let fence = null;
  for (const line of (text ?? "").split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}(?!.*`)|~{3,})/.exec(line)?.[1];
    if (mark && fence === null) fence = mark;
    else if (mark && mark[0] === fence?.[0] && mark.length >= fence.length) fence = null;
    const heading = fence === null && line.startsWith("## ") ? line.slice(3).trim().toLowerCase().replaceAll("’", "'") : null;
    if (heading !== null) {
      name = heading;
      if (!sections.has(name)) sections.set(name, []);
    } else if (name !== null) sections.get(name).push(line);
  }
  return new Map([...sections].map(([key, lines]) => {
    const value = lines.join("\n");
    return [key, keepIndent ? value.trimEnd() : value.trim()];
  }));
}

const isNone = (value) => /^`?none\b/i.test(value ?? "");

// ---------------------------------------------------------------------------------------------
// Held paths

const HELD_LISTS = { unlessLifted: "Held paths", always: "Always held paths" };

// One list: `none`, or bullets of `- \`<regex>\` — <reason>`, as the guard's rules are written. Anything
// that is not clearly one of those is refused, an indented bullet included, or an indented pattern
// with its dash: read as part of the reason above it, a path the user meant to hold would not be.
function parseHeldList(value, heading) {
  if (value === undefined) throw new DeliverError(`'## ${heading}' is missing`);
  if (value === "") throw new DeliverError(`'## ${heading}' has no value`);
  if (/^`?none`?\.?$/i.test(value.trim())) return [];
  const entries = [];
  for (const line of value.split("\n")) {
    const bullet = /^[-*][ \t]+`([^`]+)`[ \t]+(?:—|–|--?)[ \t]+(\S.*)$/.exec(line);
    if (bullet) {
      heldRegex(bullet[1], heading);
      entries.push({ pattern: bullet[1], reason: bullet[2].trim() });
    } else if (/^\s+(?![-*+]\s|\d+[.)]\s|`[^`]+`\s+(?:—|–|--?)\s)\S/.test(line) && entries.length > 0) entries.at(-1).reason += ` ${line.trim()}`;
    else if (line.trim() !== "") {
      throw new DeliverError(`'## ${heading}' takes \`none\` or bullets of a backticked pattern, a dash and a reason; got ${JSON.stringify(line)}`);
    }
  }
  return entries;
}

// Matched whatever the case: a hold too many costs the maintainer a look, one too few a bad merge.
function heldRegex(pattern, heading) {
  try {
    return new RegExp(pattern, "i");
  } catch (error) {
    throw new DeliverError(`'## ${heading}' has an invalid pattern \`${pattern}\`: ${error.message}`, { cause: error });
  }
}

// Whether a pattern holds a path, or everything in it: a link or a submodule in a held folder's place is
// one path, without the folder's last slash.
const holdsPath = (regex, name) => regex.test(name) || regex.test(`${name}/`);

// What a run may never change by itself, in any repository: the files that set its limits, apply them,
// or could switch them off. An agent's or a skill's own file can register hooks too, but only more of
// them, and none can overrule the guard: a denial wins.
const MERGE_RULES = "it says what a run may merge";
const OWN_LIMITS = [
  ["^docs/agents/delivery\\.md$", "it lists what a run holds"],
  ["(?:^|/)scripts/guard\\.mjs$|^docs/agents/guard\\.md$", "it is the guard a run works under, or its settings"],
  ["(?:^|/)\\.claude/settings(?:\\.local)?\\.json$|(?:^|/)\\.codex/(?:hooks\\.json|config\\.toml)$", "it registers the hooks a run works under"],
  ["(?:^|/)skills/(?:deliver|land)/", "it applies a run's limits"],
  ["^docs/agents/merging\\.md$", MERGE_RULES],
];

// Where a link or a submodule would bring hooks or skills with it. Left out of the forecast: a ticket
// that names one of these folders rarely replaces it.
const LINKS = { pattern: "(?:^|/)(?:\\.(?:agents|claude|codex)|skills)$", reason: "a link there brings its own hooks or skills" };

// Those limits, with the merging guide when the repository keeps it in another file.
function ownLimits(guide) {
  const limits = OWN_LIMITS.map(([pattern, reason]) => ({ pattern, reason }));
  if (guide !== null && guide !== MERGING_SETTINGS) limits.push({ pattern: `^${guide.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, reason: MERGE_RULES });
  return limits;
}

function readHeldPaths(text) {
  const sections = sectionsOf(text, { keepIndent: true });
  const held = {};
  const problems = [];
  for (const [list, heading] of Object.entries(HELD_LISTS)) {
    try {
      held[list] = parseHeldList(sections.get(heading.toLowerCase()), heading);
    } catch (error) {
      problems.push(error.message);
    }
  }
  return problems.length > 0 ? { problems } : { held, problems };
}

// A held path a ticket's text suggests it will touch: one it names, or one whose folder or file it
// mentions as a word (`migration` for `^db/migrations/`). A forecast only: what decides is the
// files the pull request really changes. The run's own limits count only when named: their words
// (`settings`, `guard`) are in too many tickets.
function forecastHolds(text, held, limits) {
  const tokens = text
    .split(/[\s`'"()[\]<>,;]+/)
    .filter((token) => !token.includes("://"))
    .map((token) => token.replaceAll("\\", "/").replace(/^\*+|[.:!?*]+$/g, "").replace(/^\.?\//, ""));
  const paths = tokens.filter((token) => /[/.]/.test(token));
  const words = new Set(tokens.filter((token) => !/[/.]/.test(token)).flatMap((token) => token.toLowerCase().split(/[^a-z0-9]+/)));
  const always = new Set(held.always.map((entry) => entry.pattern));
  const lists = [
    ...held.unlessLifted.map((entry) => ({ ...entry, liftable: !always.has(entry.pattern) })),
    ...held.always.map((entry) => ({ ...entry, liftable: false })),
    ...limits.map((entry) => ({ ...entry, liftable: false, onlyNamed: true })),
  ];
  const likely = [];
  for (const { pattern, reason, liftable, onlyNamed = false } of lists) {
    const regex = heldRegex(pattern, "Held paths");
    const named = paths.find((name) => holdsPath(regex, name));
    const mentioned = onlyNamed ? undefined : lastWords(pattern).flatMap((word) => [word, word.replace(/s$/, ""), `${word}s`]).find((form) => words.has(form));
    if (named) likely.push({ pattern, reason, liftable, because: `it names ${named}` });
    else if (mentioned) likely.push({ pattern, reason, liftable, because: `it mentions "${mentioned}"` });
  }
  return likely;
}

// The words of the last folder or file a pattern spells out, without its extension. Shorter ones
// (`app`, `src`) say too little in prose.
function lastWords(pattern) {
  const parts = pattern.split("/").map((part) => part.replace(/\\\.\w+|\\\w/g, " ").match(/[a-z0-9]{5,}/gi) ?? []);
  return (parts.filter((words) => words.length > 0).at(-1) ?? []).map((word) => word.toLowerCase());
}

// ---------------------------------------------------------------------------------------------
// Tickets

const TRIAGE_LABELS = ["needs-triage", "needs-info", "ready-for-human", "wontfix"];
const READY_FORMS = [["problem statement", "solution"], ["what to build", "acceptance criteria"]];
const DRIFT_FORM = ["what's wrong", "what's needed", "done when"];
const CLIP = 500;

const same = (a, b) => a.toLowerCase() === b.toLowerCase();

// Whether the owner's account wrote the text and made its last edit.
function isOwners(node, owner) {
  if (!node.author || !same(node.author.login, owner)) return false;
  return node.lastEditedAt ? Boolean(node.editor && same(node.editor.login, owner)) : true;
}

const nameOf = (account) => account?.login ?? "a deleted account";

function whoSpoiled(node, owner) {
  if (!node.author || !same(node.author.login, owner)) return `${nameOf(node.author)} wrote it`;
  return `${nameOf(node.editor)} edited it last`;
}

// An issue as a ticket, holding only the owner's text, and everyone else's text apart from it.
function readText(issue, owner) {
  const otherText = [];
  const other = (kind, author, url, text) => {
    if (!text?.trim()) return;
    const clipped = text.length > CLIP ? { clipped: true } : {};
    otherText.push({ issue: issue.number, kind, author, url, text: text.slice(0, CLIP), ...clipped });
  };
  const renamer = issue.renames.nodes.at(-1);
  const titler = renamer ? renamer.actor : issue.author;
  const ownTitle = Boolean(titler && same(titler.login, owner));
  if (!ownTitle) other("title", nameOf(titler), issue.url, issue.title);
  const ownBody = isOwners(issue, owner);
  if (!ownBody) other("body", nameOf(issue.lastEditedAt ? issue.editor : issue.author), issue.url, issue.body);
  let brief = null;
  const comments = [];
  for (const comment of issue.comments.nodes) {
    if (!isOwners(comment, owner)) {
      other("comment", nameOf(comment.lastEditedAt ? comment.editor : comment.author), comment.url, comment.body);
    } else if (sectionsOf(comment.body).has("agent brief")) brief = comment.body;
    else comments.push({ url: comment.url, createdAt: comment.createdAt, body: comment.body });
  }
  return { title: ownTitle ? issue.title : null, body: ownBody ? issue.body : null, brief, comments, otherText };
}

const labelsOf = (issue) => issue.labels.nodes.map((label) => label.name);
const isBug = (issue) => labelsOf(issue).includes("bug");

// The label that keeps an issue from being worked on. A label's own words are not repeated: they
// may be anyone's.
function blockingLabel(issue) {
  const labels = labelsOf(issue);
  const triage = TRIAGE_LABELS.find((label) => labels.includes(label));
  if (triage) return `it is labelled ${triage}`;
  const kind = ["blocked", "wayfinder"].find((prefix) => labels.some((label) => label.startsWith(prefix)));
  return kind ? `it has a ${kind} label` : null;
}

function assignedElsewhere(issue, viewer) {
  const assignees = issue.assignees.nodes.map((account) => account.login);
  if (assignees.length === 0 || assignees.some((login) => same(login, viewer))) return null;
  return `it is assigned to ${assignees.join(", ")}`;
}

// Why the ready gate (`settings/dev-flow.md`) turns the issue away, or null.
function notReady(issue, text, owner) {
  const labels = labelsOf(issue);
  const blocking = blockingLabel(issue);
  if (blocking) return `it is not ready: ${blocking}`;
  if (!isBug(issue) && !labels.includes("ready-for-agent")) return "it is not ready: it has no ready-for-agent or bug label";
  if (text.brief !== null) return null;
  if (text.body === null) return `it is not ready: ${whoSpoiled(issue, owner)}, so its text does not count, and it has no /triage brief from the owner`;
  const sections = sectionsOf(text.body);
  const forms = labels.includes("documentation") ? [...READY_FORMS, DRIFT_FORM] : READY_FORMS;
  if (isBug(issue) || forms.some((form) => form.every((heading) => sections.has(heading)))) return null;
  return "it is not ready: its body is no spec, ticket or drift record, so it needs /triage";
}

const isBranchFor = (branch, number) => new RegExp(`^[\\w-]+/${number}(?:-|$)`).test(branch);

// The clone's branches for an issue, the newest first.
const branchesFor = (cwd, number, ...which) =>
  (tryGit(cwd, "for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", ...which, "refs/heads") ?? "").split("\n").filter((branch) => isBranchFor(branch, number));

// Whether a pull request is for an issue, by its branch, or by saying that it closes or is part of it.
function namesIssue(pull, number) {
  const names = new RegExp(`\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of):?\\s+#${number}\\b`, "i");
  return isBranchFor(pull.headRefName, number) || names.test(pull.body ?? "");
}

// The open pull requests for an issue: linked, or naming it.
function pullsFor(issue, pulls) {
  const found = pulls.filter((pull) => namesIssue(pull, issue.number)).map((pull) => pull.number);
  // GitHub lists merged ones there too.
  const linked = issue.closedByPullRequestsReferences.nodes.filter((pull) => pull.state === "OPEN").map((pull) => pull.number);
  return [...new Set([...linked, ...found])];
}

// The issues the request means, in the order it gives them: a spec stands for its open children.
// `specs` holds those children for each spec.
function expand(github, repo, named) {
  const issues = new Map();
  const childrenOf = (issue) => issue?.subIssues?.nodes ?? [];
  const here = (ref) => same(ref.repository.nameWithOwner, repo);
  let wanted = named;
  while (wanted.length > 0) {
    const read = readIssues(github, wanted);
    for (const [number, issue] of read) issues.set(number, issue);
    const children = [...read.values()].flatMap(childrenOf).filter((ref) => ref.state === "OPEN" && here(ref));
    wanted = [...new Set(children.map((ref) => ref.number))].filter((number) => !issues.has(number));
  }
  const list = [];
  const leftOut = [];
  const specs = new Map();
  const visited = new Set();
  const leave = (number, issue, reason) => leftOut.push({ number, url: issue?.url ?? null, reasons: [reason] });
  const visit = (number) => {
    if (visited.has(number)) return;
    visited.add(number);
    const issue = issues.get(number);
    const children = childrenOf(issue);
    const open = children.filter((ref) => ref.state === "OPEN");
    if (!issue) leave(number, issue, "there is no issue with that number");
    else if (issue.typename !== "Issue") leave(number, issue, "it is a pull request, not an issue");
    else if (open.length > 0) {
      specs.set(number, open);
      // Its name could be a private repository's, so it is not repeated.
      if (!open.every(here)) leave(number, issue, "it has an open child ticket in another repository, which a run does not reach");
      for (const ref of open.filter(here)) visit(ref.number);
    } else if (children.length > 0 && sectionsOf(issue.body).has("problem statement")) leave(number, issue, "every child ticket is closed");
    else list.push(issue);
  };
  for (const number of named) visit(number);
  return { list, leftOut, issues, specs };
}

const NOTHING = /^[\s*_`-]*(?:none|nothing|n\/a)\b/i;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;

// Each stretch of a ticket's text that says what blocks it: under a `Blocked by` heading of any
// level, or after those words at the start of a line, which is where `/to-tickets` writes what it
// cannot link. A line that ends there, or in a comma, goes on: into the list below it, or the next line.
function blockedByParts(text) {
  const parts = [];
  let part = null;
  const open = (level, indent, rest) => {
    part = { level, indent, lines: [rest], listed: false };
    parts.push(part);
  };
  for (const line of (text ?? "").split(/\r?\n/)) {
    const heading = /^ {0,3}(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const rest = /^[*_]*blocked by\b[\s:*_]*(.*)$/i.exec(heading[2])?.[1];
      if (rest !== undefined) open(heading[1].length, 0, rest);
      else if (part && heading[1].length <= part.level) part = null;
      else if (part?.level === 0) part = null;
      continue;
    }
    if (part?.level > 0) {
      part.lines.push(line);
      continue;
    }
    const inline = /^(\s*)([-*+]\s+)?[*_]*blocked by\b[\s:*_]*(.*)$/i.exec(line);
    if (inline) {
      open(0, inline[2] ? inline[1].length + 1 : 0, inline[3]);
      continue;
    }
    if (!part || line.trim() === "") continue;
    const goesOn = part.listed || /(?:^|,)\s*$/.test(part.lines.at(-1));
    const listed = LIST_ITEM.test(line) && line.search(/\S/) >= part.indent;
    // `**Parent:** #2` under an empty `**Blocked by:**` is the ticket's next field.
    const isField = !listed && /^\s*(?:[-*+]\s+)?[*_]{2}[^*_#]+:/.test(line);
    const wraps = /^\s{2,}/.test(line);
    if (goesOn && !isField && (listed || wraps || !part.listed)) {
      part.lines.push(line);
      part.listed ||= listed;
    } else part = null;
  }
  return parts.map((each) => each.lines.join("\n"));
}

// The blockers a ticket's own text names. `elsewhere` is true when one is in another repository,
// whose state is not read. After a paragraph that says there are none, only a list still names any.
function blockersInText(text, repo) {
  const named = blockedByParts(text).flatMap((part) => {
    const blocks = part.split(/\n[ \t]*\n|\n(?=\s*(?:[-*+]|\d+[.)])\s)/);
    const none = blocks.findIndex((block) => NOTHING.test(block));
    return blocks.filter((block, i) => !NOTHING.test(block) && (none < 0 || i < none || LIST_ITEM.test(block)));
  });
  const reference = /(?:https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/|([\w.-]+\/[\w.-]+)#|(?<![\w/&])(?:#|GH-))(\d+)\b/gi;
  const found = [...named.join("\n").matchAll(reference)].map((match) => ({ number: Number(match[3]), repo: match[1] ?? match[2] ?? repo }));
  const own = found.filter((ref) => same(ref.repo, repo));
  return { numbers: own.map((ref) => ref.number), elsewhere: own.length < found.length };
}

const BLOCKED_ELSEWHERE = "it is blocked by an open issue in another repository";

// An issue as a ticket, with every reason of its own not to work on it. `inText` holds the blockers
// its text names, and `ownPull` is the run's own pull request for it, which is no reason.
function readCandidate(issue, { repo, owner, viewer }, pulls, ownPull = null) {
  const text = readText(issue, owner);
  const open = pullsFor(issue, pulls).filter((number) => number !== ownPull);
  const inText = [text.body, text.brief].map((part) => blockersInText(part, repo));
  const reasons = [
    issue.state !== "OPEN" && "it is closed",
    open.length > 0 && `it already has an open pull request: ${open.map((n) => `#${n}`).join(", ")}`,
    assignedElsewhere(issue, viewer),
    issue.state === "OPEN" && notReady(issue, text, owner),
    inText.some((part) => part.elsewhere) && "its text names a blocker in another repository, which is not checked: link it on GitHub instead, or remove it",
  ].filter(Boolean);
  const route = isBug(issue) ? "diagnosing-bugs" : "implement";
  return { number: issue.number, url: issue.url, route, ...text, inText: inText.flatMap((part) => part.numbers), reasons };
}

// The open blockers of an issue: linked, or in its text. A spec in `specs` stands for its open child
// tickets, listed there.
function openBlockers(issue, inText, { issues, specs, repo }) {
  const opened = (ref, seen = new Set()) => {
    const children = same(ref.repository.nameWithOwner, repo) ? specs.get(ref.number) : undefined;
    if (!children || seen.has(ref.number)) return [ref];
    seen.add(ref.number);
    return children.flatMap((child) => opened(child, seen));
  };
  const written = inText
    .filter((number) => [issues.get(number)?.state, issues.get(number)?.pullState].includes("OPEN"))
    .map((number) => ({ number, state: "OPEN", repository: { nameWithOwner: repo } }));
  const linked = issue.blockedBy.nodes.filter((ref) => ref.state === "OPEN");
  return [...linked, ...written].flatMap((ref) => opened(ref));
}

function readTickets(github, main, named) {
  const { repo, owner, viewer } = main;
  const { list, leftOut, issues, specs } = expand(github, repo, named);
  const pulls = readPages((after) => github(PULLS_QUERY, { after }).repository.pullRequests);
  const otherText = [];
  const notes = [];
  for (const number of specs.keys()) {
    const issue = issues.get(number);
    otherText.push(...readText(issue, owner).otherText);
    const blocked = issue.blockedBy.nodes.some((ref) => ref.state === "OPEN") ? "it has an open blocker" : null;
    const states = [blockingLabel(issue), assignedElsewhere(issue, viewer), blocked].filter(Boolean);
    if (states.length > 0) notes.push(`#${number} is a spec whose child tickets are planned, though ${states.join(", ")}.`);
  }

  const candidates = list.map((issue) => {
    const { otherText: others, ...candidate } = readCandidate(issue, main, pulls);
    otherText.push(...others);
    return candidate;
  });
  const unread = [...new Set(candidates.flatMap((ticket) => ticket.inText))].filter((number) => !issues.has(number));
  for (const [number, issue] of readIssues(github, unread)) issues.set(number, issue);

  for (const ticket of candidates) ticket.blockers = openBlockers(issues.get(ticket.number), ticket.inText, { issues, specs, repo });

  // Leaving a ticket out leaves out what waits on it, so go round until nothing changes.
  const known = new Set([...candidates, ...leftOut].map((entry) => entry.number));
  let kept = candidates;
  for (;;) {
    const numbers = new Set(kept.map((ticket) => ticket.number));
    for (const ticket of kept) {
      if (ticket.reasons.length > 0) continue;
      for (const blocker of ticket.blockers) {
        if (!same(blocker.repository.nameWithOwner, repo)) ticket.reasons.push(BLOCKED_ELSEWHERE);
        else if (!numbers.has(blocker.number)) {
          ticket.reasons.push(`it is blocked by #${blocker.number}, which is ${known.has(blocker.number) ? "left out too" : "open and not on the list"}`);
        }
      }
    }
    const next = kept.filter((ticket) => ticket.reasons.length === 0);
    if (next.length === kept.length) break;
    kept = next;
  }
  for (const { number, url, title, reasons } of candidates) {
    if (reasons.length > 0) leftOut.push({ number, title, url, reasons: [...new Set(reasons)] });
  }
  const tickets = kept.map(({ reasons: _reasons, inText: _inText, blockers, ...ticket }) => ({
    ...ticket,
    blockedBy: [...new Set(blockers.map((ref) => ref.number))],
  }));
  return { tickets, leftOut, specs: [...specs.keys()], otherText, notes };
}

// The tickets with every blocker before what waits on it, otherwise in the order given, and each
// group that waits on itself, as its members with the blockers inside the group.
function orderTickets(tickets) {
  const ordered = [];
  const waiting = new Map(tickets.map((ticket) => [ticket.number, ticket]));
  const pending = (number) => waiting.get(number).blockedBy.filter((blocker) => waiting.has(blocker));
  for (;;) {
    const next = [...waiting.values()].find((ticket) => pending(ticket.number).length === 0);
    if (!next) break;
    ordered.push(next);
    waiting.delete(next.number);
  }
  const reach = new Map();
  for (const number of waiting.keys()) {
    const seen = new Set();
    const queue = pending(number);
    for (const blocker of queue) {
      if (seen.has(blocker)) continue;
      seen.add(blocker);
      queue.push(...pending(blocker));
    }
    reach.set(number, seen);
  }
  const cycles = [];
  const grouped = new Set();
  for (const number of waiting.keys()) {
    if (grouped.has(number) || !reach.get(number).has(number)) continue;
    const members = [...waiting.keys()].filter((other) => reach.get(number).has(other) && reach.get(other).has(number));
    for (const member of members) grouped.add(member);
    cycles.push(members.map((member) => ({ number: member, blockedBy: pending(member).filter((blocker) => members.includes(blocker)) })));
  }
  return { ordered, cycles };
}

// ---------------------------------------------------------------------------------------------
// What stops a run

// How a check ended. A conclusion this script does not know counts as a failure.
function readCheck(node) {
  if (node.typename === "StatusContext") {
    const state = node.state === "SUCCESS" ? "passed" : ["PENDING", "EXPECTED"].includes(node.state) ? "pending" : "failed";
    return { name: node.context, state };
  }
  if (node.status !== "COMPLETED") return { name: node.name, state: "pending" };
  const state = { SUCCESS: "passed", SKIPPED: "skipped", NEUTRAL: "skipped" }[node.conclusion] ?? "failed";
  return { name: node.name, state, cancelled: node.conclusion === "CANCELLED" };
}

// Whether `main` is green. A release's stamp commit runs few of the checks or none, so it is judged
// together with the merge under it, the newer result of a check counting. A skipped check has no
// result, so it neither passes for one nor hides an older one.
function mainRefusal(branch, history) {
  const checks = new Map();
  const worst = ["passed", "pending", "failed"];
  let reported = false;
  let overflow = null;
  for (const commit of history) {
    const contexts = commit.statusCheckRollup?.contexts;
    const read = (contexts?.nodes ?? []).map(readCheck).filter((check) => check.state !== "skipped");
    const passed = new Set(read.filter((check) => check.state === "passed").map((check) => check.name));
    const newer = new Set(checks.keys());
    for (const { name, state, cancelled } of read) {
      if (newer.has(name) || (cancelled && passed.has(name))) continue;
      if (worst.indexOf(state) > worst.indexOf(checks.get(name))) checks.set(name, state);
    }
    if (contexts && contexts.totalCount > contexts.nodes.length && commit.statusCheckRollup.state !== "SUCCESS") overflow ??= { red: ["FAILURE", "ERROR"].includes(commit.statusCheckRollup.state) };
    if (commit.messageHeadline.startsWith("chore(release):")) continue;
    reported = read.length > 0;
    break;
  }
  const named = (state) => [...checks].filter(([, value]) => value === state).map(([name]) => name).join(", ");
  const clear = "Fix it, or find out why, before starting: every ticket would be built on it.";
  if (named("failed")) return { id: "main", red: true, reason: `${branch} is red: ${named("failed")}`, clear };
  if (overflow) return { id: "main", ...overflow, reason: `${branch} is red, or still running: it has more checks than could be read, and not all have passed`, clear };
  if (named("pending")) return { id: "main", reason: `${branch} is still running: ${named("pending")}`, clear: "Wait for its checks to finish, then plan again." };
  if (!reported) return { id: "main", reason: `no check has reported on ${branch}'s newest merge, so it is not known to be green`, clear: "Wait for its checks, or run them on it by hand: a run has nothing else to tell it that a merge broke something." };
  return null;
}

function treeRefusal(cwd) {
  const changed = git(cwd, "status", "--porcelain").split("\n").filter(Boolean).map((line) => line.slice(3));
  if (changed.length === 0) return null;
  const shown = changed.slice(0, 5).join(", ") + (changed.length > 5 ? ` and ${changed.length - 5} more` : "");
  return { id: "tree", reason: `the tree is dirty: ${shown}`, clear: "Commit, move or discard the changes yourself, then plan again." };
}

// The private companion's own state. Its repository's name is never printed. It is compared with its
// remote rather than fetched, since this script writes nothing.
function companionState(cwd, workspace) {
  const value = sectionsOf(workspace).get("private companion");
  if (value === undefined || isNone(value)) return {};
  const folder = /^`?([\w.-]+(?:\/[\w.-]+)*\/?)`?(?:\s|$)/.exec(value)?.[1];
  const refuse = (reason, clear) => ({ refusal: { id: "companion", reason, clear } });
  if (!folder?.endsWith("/")) {
    return refuse("`Private companion` in docs/agents/workspace.md does not start with the companion's folder", "Write the folder first, ending in `/`, such as `private/`.");
  }
  const dir = path.join(topFolder(cwd), folder);
  if (!existsSync(path.join(dir, ".git"))) return { note: `The companion at ${folder} is not checked out here, so the run cannot commit to it.` };
  const read = (...args) => readGit(dir, "companion", args)?.trim() ?? null;
  const status = read("status", "--porcelain");
  if (status === null) throw new DeliverError("companion git status failed");
  if (status !== "") return refuse(`the companion at ${folder} has uncommitted changes`, "Commit or discard them there, then plan again.");
  const branch = read("symbolic-ref", "--short", "HEAD");
  const remote = branch && read("ls-remote", "origin", `refs/heads/${branch}`)?.split(/\s/)[0];
  if (!remote || remote !== read("rev-parse", "HEAD")) {
    return refuse(`the companion at ${folder} is not at the same commit as its remote branch, or the two could not be compared`, "Pull or push it there, then plan again.");
  }
  return {};
}

// Whether the guard is on, for this clone: only its denial of `prove-guard` gives these options.
function guardRefusal(cwd, { session, guarded }) {
  const clear =
    "Run `node .agents/skills/deliver/deliver.mjs prove-guard` as a command of its own, and pass on the options its denial gives. If it runs instead of being denied, the guard is off: register it with `node scripts/sync-agents.mjs`, trust the project's hooks (`/hooks` in Codex), and open a new session.";
  if (!session || session === "unknown" || !guarded) return { id: "guard", reason: "the guard has not been seen to deny anything in this session", clear };
  const [here, there] = [cwd, guarded].map(cloneOf);
  if (here !== null && here === there) return null;
  return { id: "guard", reason: `the guard that answered protects ${guarded}, not this clone`, clear: "Open the session in the checkout the run is for, and start it there." };
}

// Codex calls its usual mode `default` whether its automatic reviewer or the user answers a request.
function codexReviews(codexHome) {
  const topLevel = (readLocal(path.join(codexHome, "config.toml")) ?? "").split(/^[ \t]*\[/m)[0];
  return /^[ \t]*approvals_reviewer[ \t]*=[ \t]*["']auto_review["']/m.test(topLevel);
}

function modeRefusal({ harness, "permission-mode": mode = "unknown" }, codexHome) {
  if (["bypassPermissions", "dontAsk"].includes(mode)) return null;
  if (harness === "claude" ? mode === "auto" : ["default", "acceptEdits"].includes(mode) && codexReviews(codexHome)) return null;
  const clear =
    harness === "claude"
      ? "Switch the session to auto mode, then prove the guard again: its denial gives the mode."
      : 'Set `approvals_reviewer = "auto_review"` at the top level of Codex\'s config.toml, leave plan mode, and open a new session.';
  return { id: "permission-mode", reason: `permission mode \`${mode}\` could stop to ask, with nobody there to answer`, clear };
}

// The calls that matter here, by the names each harness gives them. Codex calls every shell `Bash`,
// and takes `Edit` and `Write` for its `apply_patch`.
const CALLS = {
  claude: { "shell commands": ["Bash", "PowerShell"], "file edits": ["Edit", "Write", "MultiEdit", "NotebookEdit"] },
  codex: { "shell commands": ["Bash"], "file edits": ["Edit", "Write", "apply_patch"] },
};
const OTHER_CALLS = "every other call";

// No matcher at all matches every name, as `new RegExp(undefined)` does.
const matches = (matcher, name) => matcher === "*" || new RegExp(matcher).test(name);

// What a matcher covers in Claude Code: the kinds above, any other call it names, and every other
// call when it matches a name nothing has.
function callsMatching(matcher) {
  const kinds = Object.entries(CALLS.claude).filter(([, tools]) => tools.some((tool) => matches(matcher, tool)));
  if (matches(matcher, "NoSuchCall")) return [...kinds.map(([kind]) => kind), OTHER_CALLS];
  const known = Object.values(CALLS.claude).flat();
  const others = matcher.match(/\w+/g)?.filter((word) => !known.some((tool) => tool.includes(word))) ?? [];
  return [...kinds.map(([kind]) => kind), ...others.map((word) => `calls matching ${word}`)];
}

function codexCovers(matcher, calls) {
  if (calls === OTHER_CALLS) return matches(matcher, "NoSuchCall");
  const tools = CALLS.codex[calls] ?? [calls.replace("calls matching ", "")];
  return tools.some((tool) => matches(matcher, tool));
}

// What a harness's hooks run before a tool call: each script by its path in the repository, or a
// hook's whole command when it names none, with its matcher.
function toolHooks(file) {
  const text = readLocal(file);
  if (text === null) return [];
  const entries = JSON.parse(text).hooks?.PreToolUse ?? [];
  return entries.flatMap(({ matcher, hooks = [] }) =>
    hooks.map((hook) => {
      const root = /"?(?:\$\{?CLAUDE_PROJECT_DIR\}?|\$\(git rev-parse --show-toplevel\))"?[\\/]/g;
      const command = [hook.command, ...(hook.args ?? [])].join(" ").replace(root, "");
      const script = command.split(/[\s"']+/).find((word) => /\.(?:[cm]?[jt]s|sh|ps1|py|rb)$/.test(word));
      return { name: (script ?? command).replaceAll("\\", "/").replace(/^\.\//, ""), matcher };
    }),
  );
}

function hooksRefusal(cwd) {
  const root = topFolder(cwd);
  const clear = "Register each in `.codex/hooks.json` under `PreToolUse` too, for the same calls, and trust it (`/hooks`), or run this batch in Claude Code.";
  try {
    const inCodex = toolHooks(path.join(root, ".codex", "hooks.json"));
    const inClaude = ["settings.json", "settings.local.json"].flatMap((file) => toolHooks(path.join(root, ".claude", file)));
    const onlyClaude = inClaude.flatMap(({ name, matcher }) =>
      callsMatching(matcher)
        .filter((calls) => !inCodex.some((hook) => hook.name === name && codexCovers(hook.matcher, calls)))
        .map((calls) => `${name} (${calls})`),
    );
    if (onlyClaude.length === 0) return null;
    return { id: "hooks", reason: `only Claude Code runs these before a tool call: ${[...new Set(onlyClaude)].join(", ")}`, clear };
  } catch (error) {
    return { id: "hooks", reason: `the registered hooks could not be compared: ${error.message}`, clear: "Correct `.claude/settings.json`, `.claude/settings.local.json` or `.codex/hooks.json`, then plan again." };
  }
}

// A merging guide is prose, and prose cannot be read for certain, so nothing in it is interpreted: the
// repository's owner allows runs by writing this sentence, and without it none starts.
const GRANT = "A delivery run's grant covers the pull requests it opens.";

// A line that opens a fenced code block, alone or as the first line of list items.
const FENCE = /^( *)((?:(?:[-*+]|\d+[.)]) +)*)(`{3,}(?![^\n]*`)|~{3,})[^\n]*/m;

// Markdown without its comments and fenced code blocks. One that is never closed runs to the end, as
// GitHub shows it, and a mark of one kind inside the other is only text.
function shownText(markdown) {
  let rest = markdown.replaceAll("\t", "    ");
  let shown = "";
  for (;;) {
    const comment = rest.indexOf("<!--");
    const fence = FENCE.exec(rest);
    if (comment < 0 && !fence) return shown + rest;
    const inComment = comment >= 0 && (!fence || comment < fence.index);
    shown += rest.slice(0, inComment ? comment : fence.index);
    const end = inComment ? commentEnd(rest, comment) : fenceEnd(rest, fence);
    if (end === null) return shown;
    rest = rest.slice(end);
  }
}

function commentEnd(text, start) {
  const close = text.indexOf("-->", start + 4);
  return close < 0 ? null : close + 3;
}

// A block closes with as many of its own marks, at about its own depth: a mark further out belongs to
// whatever follows the list item, and one further in is part of the code.
function fenceEnd(text, { index, 0: opener, 1: indent, 2: bullets, 3: mark }) {
  const column = indent.length + bullets.length;
  const least = bullets ? column : Math.max(0, column - 3);
  const from = index + opener.length;
  const close = new RegExp(`^ {${least},${Math.max(3, column)}}${mark}${mark[0]}* *$`, "m").exec(text.slice(from));
  return close && from + close.index + close[0].length;
}

const ATX_HEADING = /^ {0,3}#{1,6}(?: +.*)?$/;

// An item that opens with a heading sets the margin for the example and prose
// below it. Blank lines keep that margin. Dedenting can return to an outer item.
function* guideLines(text) {
  const margins = [0];
  for (const raw of text.split("\n")) {
    const indent = raw.search(/\S/);
    if (indent >= 0) {
      while (indent < margins.at(-1)) margins.pop();
    }
    const line = raw.slice(margins.at(-1));
    const nested = [];
    let content = line;
    for (;;) {
      const marker = /^ {0,3}(?:[-*+]|\d+[.)]) {1,4}(?=\S)/.exec(content);
      if (!marker) break;
      content = content.slice(marker[0].length);
      nested.push(raw.length - content.length);
    }
    if (nested.length && ATX_HEADING.test(content)) {
      for (const column of nested) margins.push(column);
      yield content;
    } else yield line;
  }
}

// Headings and thematic breaks end a paragraph even without a blank line.
// A Setext underline turns the preceding paragraph into the heading itself.
function guideParagraphs(text) {
  const paragraphs = [];
  let lines = [];
  for (const line of guideLines(text)) {
    if (lines.length && /^ {0,3}(?:=+|-+) *$/.test(line) && !LIST_ITEM.test(lines[0])) {
      lines = [];
      continue;
    }
    const heading = ATX_HEADING.test(line);
    const thematic = /^ {0,3}([-*_])(?: *\1){2,} *$/.test(line);
    const boundary = heading || thematic || !line.trim();
    if (boundary || LIST_ITEM.test(line)) {
      if (lines.length) paragraphs.push(lines.join("\n"));
      lines = [];
    }
    // Indentation can continue prose but cannot start it.
    if (!boundary && (lines.length || !line.startsWith("    "))) lines.push(line);
  }
  if (lines.length) paragraphs.push(lines.join("\n"));
  return paragraphs;
}

// Whether the guide says so as a sentence of its own, in any paragraph or bullet, however it is
// wrapped. Quoted, inside a longer sentence, in a code block or in a comment, it says nothing.
function allowsRuns(guide) {
  const text = shownText(guide.replaceAll("\r\n", "\n"));
  return guideParagraphs(text).some((block) => {
    // Four spaces after a list marker and its space also introduce code.
    const content = block.replace(LIST_ITEM, "");
    if (content.startsWith("    ")) return false;
    const said = content.trim().replace(/\s+/g, " ").replaceAll("’", "'");
    const at = said.indexOf(GRANT);
    return at >= 0 && /(?:^|[.!?][*_)"'”]*\s)[*_]*$/.test(said.slice(0, at));
  });
}

function guideRefusal({ file, text }) {
  const refuse = (reason, clear) => ({ id: "merging-guide", reason, clear });
  if (file === null) return refuse("`## Guide` in docs/agents/merging.md does not start with the guide's path", "Write the path first, from the repository root.");
  if (text === null) return refuse(`the merging guide ${file} is not on main, or is too long to read whole`, "Correct `## Guide` in docs/agents/merging.md.");
  if (allowsRuns(text)) return null;
  return refuse(
    `the merging guide ${file} does not say that a delivery run may merge its own pull requests`,
    `If the user agrees, add this sentence to it exactly, and merge the change: "${GRANT}"`,
  );
}

// ---------------------------------------------------------------------------------------------
// Questions

const MAJOR = /(?<!\b(?:no|not a|without a|without|non-?|any)[ -])\b(?:breaking changes?|major (?:version|bump|release))\b/i;

// Whether a setting's definition gives a repository on this release scheme a value. A default can
// leave some without one (`Otherwise there is none`), and those are completed like any other setting.
function hasDefault(definition, scheme) {
  const text = /^- \*\*Default:\*\*[^]*?(?=^- \*\*|(?![^]))/m.exec(definition)?.[0];
  if (text === undefined) return false;
  if (new RegExp(`^\\s*- \`${scheme}\` — there is none\\b`, "m").test(text)) return false;
  return !/\bOtherwise there is none\b/.test(text) || text.includes(`\`Scheme: ${scheme}\``);
}

const schemeOf = (settings) => /[\w-]+/.exec(sectionsOf(settings.get("releases.md")).get("scheme") ?? "")?.[0] ?? "";

// The settings a skill of the run would stop to ask for: no value on `main`, and no default.
function missingSettings(root, settings) {
  const missing = new Map();
  const scheme = schemeOf(settings);
  for (const skill of RUN_SKILLS) {
    const dir = path.join(root, ".agents", "skills", skill, "settings");
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir)) {
      const text = readLocal(path.join(dir, file)) ?? "";
      const present = sectionsOf(settings.get(file));
      for (const match of text.replaceAll("\r\n", "\n").matchAll(/^## (.+)\n+- \*\*Read by:\*\* (.+)$/gm)) {
        const name = match[1].trim();
        const readers = match[2].split(",").map((reader) => reader.trim());
        const definition = sectionsOf(text).get(name.toLowerCase());
        if (!readers.includes(skill) || hasDefault(definition, scheme) || present.has(name.toLowerCase())) continue;
        missing.set(`setting:${path.basename(file, ".md")}/${name}`, `docs/agents/${file} has no \`## ${name}\``);
      }
    }
  }
  return missing;
}

// A hold's reason is written as a sentence, so inside one of ours it loses its full stop.
const inBrackets = (reason) => `(${reason.replace(/\.$/, "")})`;

function askQuestions(tickets, held, { root, settings }) {
  const questions = [];
  for (const { pattern, reason } of held?.unlessLifted ?? []) {
    const likely = tickets.filter((ticket) => ticket.likelyHeld.some((hold) => hold.pattern === pattern && hold.liftable));
    if (likely.length === 0) continue;
    const numbers = likely.map((ticket) => ticket.number);
    const list = (tickets) => tickets.map((ticket) => `#${ticket.number}`).join(", ");
    const anyway = likely.filter((ticket) => ticket.likelyHeld.some((hold) => !hold.liftable));
    const except = anyway.length > 0 ? ` ${list(anyway)} would still wait for you: it may also change a path that is always held.` : "";
    questions.push({
      id: `lift:${pattern}`,
      kind: "lift",
      tickets: numbers,
      question: `${list(likely)} may change \`${pattern}\`, which is held ${inBrackets(reason)}. Lift that for this run, so such a pull request lands? Otherwise it waits for you.${except}`,
    });
  }
  const unversioned = schemeOf(settings) === "none";
  for (const ticket of tickets) {
    if (unversioned || !MAJOR.test(ownText(ticket))) continue;
    questions.push({
      id: `major:${ticket.number}`,
      kind: "major",
      tickets: [ticket.number],
      question: `#${ticket.number} may need a major version bump. Approve one for it? Otherwise it is parked if it does.`,
    });
  }
  for (const [id, gap] of missingSettings(root, settings)) {
    questions.push({ id, kind: "setting", tickets: [], question: `${gap}, which a skill of the run needs. What is its value?` });
  }
  return questions;
}

const ownText = ({ title, body, brief, comments }) => [title, body, brief, ...comments.map((comment) => comment.body)].filter(Boolean).join("\n");

// ---------------------------------------------------------------------------------------------
// Plan and start

function readMain(github) {
  const data = github(MAIN_QUERY);
  const target = data.repository?.defaultBranchRef?.target;
  if (!target) throw new DeliverError("GitHub shows no such repository, or it has no commits");
  const settings = new Map();
  for (const { name, object } of target.settings?.object?.entries ?? []) {
    if (typeof object?.text !== "string") continue;
    if (object.isTruncated) throw new DeliverError(`docs/agents/${name} is too long to read whole`);
    settings.set(name, object.text);
  }
  return {
    viewer: data.viewer.login,
    repo: data.repository.nameWithOwner,
    owner: data.repository.owner.login,
    branch: data.repository.defaultBranchRef.name,
    sha: target.oid,
    history: target.history.nodes,
    settings,
  };
}

function readGuide(github, main) {
  const own = { file: MERGING_SETTINGS, text: main.settings.get("merging.md") ?? "" };
  const value = sectionsOf(own.text).get("guide");
  if (value === undefined) return own;
  const written = /^(?:`([^`]+)`|\[[^\]]*\]\(([^)\s]+)\)|([\w./-]+\.\w+))/.exec(value);
  const moved = (written?.[1] ?? written?.[2] ?? written?.[3] ?? null)?.replace(/^\.\//, "") ?? null;
  if (moved === own.file) return own;
  if (moved === null) return { file: null, text: null };
  const blob = github(FILE_QUERY, { expression: `${main.sha}:${moved}` }).repository.object;
  return { file: moved, text: blob?.isTruncated ? null : (blob?.text ?? null) };
}

function checkHarness({ harness }) {
  if (!HARNESSES.includes(harness)) throw new DeliverError(`--harness must be one of: ${HARNESSES.join(", ")}`);
}

// What stops a session from carrying a run, whether it starts one or resumes it.
const sessionRefusals = (cwd, options, codexHome) => [guardRefusal(cwd, options), modeRefusal(options, codexHome), options.harness === "codex" && hooksRefusal(cwd)];

const sayRefusals = (refusals) => refusals.map(({ reason, clear }) => `${reason}. ${clear}`).join(" ");

function checkOptions(cwd, positionals, options) {
  if (positionals.length === 0) throw new DeliverError("name a spec or at least one ticket: <n>...");
  const numbers = positionals.map((word) => {
    if (!/^#?[1-9]\d*$/.test(word)) throw new DeliverError(`expected an issue number; got ${word}`);
    return Number(word.replace("#", ""));
  });
  const [, owner, name] = /^([\w.-]+)\/([\w.-]+)$/.exec(options.repo ?? "") ?? [];
  if (!owner) throw new DeliverError("--repo <owner/name> is required: the `Public repository` setting");
  checkHarness(options);
  // The held paths of one repository must never be applied to a checkout of another.
  const origin = /[/:]([^/:]+\/[^/:]+?)(?:\.git)?\/?$/.exec(tryGit(cwd, "remote", "get-url", "origin") ?? "")?.[1];
  if (!origin || !same(origin, `${owner}/${name}`)) {
    throw new DeliverError(`this checkout's origin is not ${owner}/${name}`);
  }
  return { numbers: [...new Set(numbers)], owner, name };
}

// Git for Windows names its own sh. Use the matching Git Bash launcher,
// never a PATH lookup for bash (which can select WSL). The helper only
// identifies the shell. Checks stay literal tool calls visible to both hooks.
function deliveryShell(cwd) {
  if (process.platform !== "win32") return "bash";
  const sh = tryGit(cwd, "var", "GIT_SHELL_PATH")?.replaceAll("\\", "/");
  const root = sh?.match(/^([a-z]:\/.*)\/usr\/bin\/sh\.exe$/i)?.[1];
  if (!root) throw new DeliverError("Cannot identify Git Bash from git var GIT_SHELL_PATH. Verify Git for Windows before delivery.");
  const shell = `${root}/bin/bash.exe`;
  if (!existsSync(shell)) throw new DeliverError(`Git Bash is missing at ${shell}. Verify Git for Windows before delivery.`);
  return shell;
}

function plan(record, { positionals, values: options }, { cwd, graphql, codexHome }) {
  const { numbers, owner, name } = checkOptions(cwd, positionals, options);
  const shell = deliveryShell(cwd);
  const github = githubOf({ repository: `${owner}/${name}` }, graphql);
  const main = readMain(github);
  const { tickets: unordered, leftOut, specs, otherText, notes } = readTickets(github, main, numbers);
  const { ordered, cycles } = orderTickets(unordered);
  const { held = null, problems } = readHeldPaths(main.settings.get(path.basename(DELIVERY_SETTINGS)));
  const guide = readGuide(github, main);
  const companion = companionState(cwd, main.settings.get("workspace.md"));
  const active = readRun(record);

  const refusals = [
    active.active && { id: "run", reason: alreadyActive(active), clear: `Let it finish, or end it from its own session. If the user wants it ended from here, use ${FORCE}.` },
    ...sessionRefusals(cwd, options, codexHome),
    mainRefusal(main.branch, main.history),
    treeRefusal(cwd),
    companion.refusal,
    problems.length > 0 && {
      id: "held-paths",
      reason: `${DELIVERY_SETTINGS} on ${main.branch}: ${problems.join("; ")}`,
      clear: `Write both lists with the user, \`none\` included, and merge that change: ${Object.values(HELD_LISTS).map((heading) => `\`## ${heading}\``).join(" and ")}.`,
    },
    guideRefusal(guide),
    ...cycles.map((cycle) => ({
      id: "cycle",
      reason: `these tickets wait on each other: ${cycle.map(({ number, blockedBy }) => `#${number} on ${blockedBy.map((n) => `#${n}`).join(", ")}`).join("; ")}`,
      clear: "Remove the blocker that is wrong, or leave those tickets out.",
    })),
    unordered.length === 0 && { id: "tickets", reason: "no ticket is left to deliver", clear: "Clear what `leftOut` names, or name other tickets." },
  ].filter(Boolean);

  const tickets = (cycles.length > 0 ? unordered : ordered).map((ticket) => ({
    ...ticket,
    likelyHeld: held ? forecastHolds(ownText(ticket), held, ownLimits(guide.file)) : [],
  }));
  return {
    ready: refusals.length === 0,
    shell,
    repository: main.repo,
    main: main.sha,
    refusals,
    questions: askQuestions(tickets, held, { root: topFolder(cwd), settings: main.settings }),
    order: cycles.length > 0 ? null : tickets.map((ticket) => ticket.number),
    tickets,
    leftOut,
    specs,
    held,
    forecast: "`likelyHeld` is a forecast from each ticket's text. Whether a pull request is held is decided by the files it changes.",
    mergingGuide: guide.file,
    notes: [...notes, companion.note].filter(Boolean),
    otherText,
  };
}

function readAnswers(cwd, file) {
  if (file === undefined) return {};
  try {
    const answers = JSON.parse(readFileSync(path.resolve(cwd, file), "utf8"));
    if (answers && typeof answers === "object" && !Array.isArray(answers)) return answers;
  } catch (error) {
    throw new DeliverError(`--answers ${file} could not be read as JSON: ${error.message}`, { cause: error });
  }
  throw new DeliverError(`--answers ${file} must hold one JSON object of answers by question id`);
}

function checkAnswers({ questions, held }, answers) {
  const unanswered = questions.filter((question) => !Object.hasOwn(answers, question.id));
  if (unanswered.length > 0) {
    throw new DeliverError(`these questions have no answer: ${unanswered.map((question) => `${question.id} (${question.question})`).join(" ")}`);
  }
  const lifts = [...held.unlessLifted, ...held.always].map((entry) => `lift:${entry.pattern}`);
  const known = new Set([...questions.map((question) => question.id), ...lifts]);
  for (const [id, answer] of Object.entries(answers)) {
    if (!known.has(id)) throw new DeliverError(`${id} answers no question, and is no held path`);
    const valid = id.startsWith("setting:") ? typeof answer === "string" && answer.trim() : typeof answer === "boolean";
    if (!valid) throw new DeliverError(`${id} needs ${id.startsWith("setting:") ? "the setting's value as text" : "true or false"}`);
  }
}

function start(record, args, context) {
  const { values } = args;
  const active = readRun(record);
  if (active.active) throw new DeliverError(alreadyActive(active));
  const planned = plan(record, args, context);
  if (!planned.ready) {
    throw new DeliverError(`The run cannot start. ${sayRefusals(planned.refusals)}`);
  }
  if (values.preview !== planned.order.join(",")) {
    throw new DeliverError("The preview is missing or the ticket order changed. Run plan again, show the new preview and pass its order to start with --preview.");
  }
  const answers = readAnswers(context.cwd, values.answers);
  checkAnswers(planned, answers);
  const always = new Set(planned.held.always.map((entry) => entry.pattern));
  const lifted = (pattern) => answers[`lift:${pattern}`] === true;
  const startedAt = context.now().toISOString();
  const run = {
    session: values.session,
    startedAt,
    updatedAt: startedAt,
    checkout: topFolder(context.cwd),
    repository: planned.repository,
    shell: planned.shell,
    main: planned.main,
    tickets: planned.tickets.map(({ number, title, url, route, blockedBy }) => ({ number, title, url, route, blockedBy, state: "waiting" })),
    leftOut: planned.leftOut,
    specs: planned.specs,
    parksInARow: [],
    log: [],
    answers,
    held: {
      unlessLifted: planned.held.unlessLifted.map((entry) => ({ ...entry, lifted: lifted(entry.pattern) && !always.has(entry.pattern) })),
      always: planned.held.always,
      ownLimits: [...ownLimits(planned.mergingGuide), LINKS],
    },
  };
  const helper = helperPath(record);
  try {
    mkdirSync(path.dirname(record));
  } catch (error) {
    const other = readRun(record);
    if (!other.active) throw error;
    throw new DeliverError(alreadyActive(other), { cause: error });
  }
  try {
    writeFileSync(record, `${JSON.stringify(run, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    removeEmptyDirectory(path.dirname(record));
    throw error;
  }
  try {
    copyFileSync(fileURLToPath(import.meta.url), helper, constants.COPYFILE_EXCL);
  } catch (error) {
    unlinkSync(record);
    removeEmptyDirectory(path.dirname(record));
    throw error;
  }
  return { started: true, helper, run, stillHeld: [...always].filter(lifted), notes: planned.notes, next: nextAction(run) };
}

// A file added during the run belongs to someone else. Leave it and its directory alone.
function removeEmptyDirectory(dir) {
  try {
    rmdirSync(dir);
  } catch (error) {
    if (!["ENOTEMPTY", "EEXIST"].includes(error.code)) throw error;
  }
}

function end(record, { values: { session, force } }) {
  const { active, run, problem } = readRun(record);
  if (!active) throw new DeliverError("No delivery run is active in this clone");
  if (!force) {
    if (problem) throw new DeliverError(problem);
    if (!session) throw new DeliverError("end needs --session <id>, or --force on the user's word");
    if (session !== run.session) {
      throw new DeliverError(`This clone's delivery run belongs to session ${run.session}. If the user wants it ended from here, use ${FORCE}.`);
    }
  }
  const facts = isWhole(run) ? factsOf(run) : null;
  const dir = path.dirname(record);
  // Force can clear a damaged record, never follow a link into another directory.
  if (!lstatSync(dir).isDirectory()) {
    unlinkSync(dir);
  } else {
    if (isWhole(run) && !isMissing(helperPath(record))) unlinkSync(helperPath(record));
    if (lstatSync(record).isDirectory()) rmdirSync(record);
    else unlinkSync(record);
    removeEmptyDirectory(dir);
  }
  return { ended: true, run, report: facts };
}

// ---------------------------------------------------------------------------------------------
// The run, ticket by ticket

// How many fixes one problem gets, how many rounds of fixes a ticket gets, and how many parks in a
// row, each for its own reason, halt the run.
const MAX_FIXES = 2;
const MAX_ROUNDS = 5;
const MAX_PARKS = 2;

const STATES = ["waiting", "implementing", "open", "landing", "landed", "held", "parked", "left out"];
const ACTIONS = { waiting: "start", implementing: "implement", preparing: "fix", fixing: "fix", open: "check", landing: "land", merged: "watch" };

// Where a ticket stands, when that decides more than its state does: a problem waits for its fix, or
// its merge's release and deploys are not known to be good yet.
function stageOf(ticket) {
  if (ticket.state === "landed" && !ticket.settled) return "merged";
  if (!ticket.problems?.length) return ticket.state;
  return ticket.pr && !ticket.fixHead ? "preparing" : "fixing";
}

// The ticket whose merge is watched, or else the one being worked on, or else the next to start. Every
// blocker comes before what waits on it.
const currentTicket = (run) =>
  [(stage) => stage === "merged", (stage) => stage !== "waiting" && stage in ACTIONS, (stage) => stage === "waiting"]
    .map((isNext) => run.tickets.find((ticket) => isNext(stageOf(ticket))))
    .find(Boolean);

const logged = (run, event) => run.log.filter((entry) => entry.event === event);
const fixesOf = (run, ticket) => logged(run, "fixed").filter((entry) => entry.ticket === ticket.number);

// Keep refusals across worker changes, including those recorded by an earlier session.
function refusalsOf(run) {
  return run.log
    .filter((entry) => ["denied", "merge-refused"].includes(entry.event) || entry.why === "denied" || entry["merge-refused"] === "yes")
    .map(({ ticket, text, problems }) => ({ ticket, text: toldBy({ text, problem: problems }) }));
}

function nextAction(run) {
  if (run.halted) return { action: "halt", ...run.halted };
  const ticket = currentTicket(run);
  if (!ticket) return { action: "finish" };
  const { number, title, url, route, pr, branch } = ticket;
  const stage = stageOf(ticket);
  const fixes = fixesOf(run, ticket);
  const denied = refusalsOf(run);
  return {
    action: ACTIONS[stage],
    shell: run.shell,
    ...(denied.length ? { denied } : {}),
    ticket: number,
    title,
    url,
    route,
    pr,
    branch,
    ...(ACTIONS[stage] === "fix" ? { problems: ticket.problems, round: fixes.length + 1, fixHead: ticket.fixHead } : {}),
    // The names to use again if one of these comes back.
    ...(fixes.length > 0 ? { fixedBefore: [...new Set(fixes.flatMap((entry) => entry.problems))] } : {}),
    // oxlint-disable-next-line unicorn/no-thenable -- The documented next.then array of event names is never callable.
    then: Object.keys(EVENTS).filter((name) => EVENTS[name].from?.includes(stage)),
  };
}

// The next action, with the ticket's text as it is now where someone is about to work from it: the
// owner's in the action, and anyone else's apart from it.
function answer(run, github) {
  const next = nextAction(run);
  if (!["implement", "fix"].includes(next.action)) return { next };
  const issue = readIssues(github, [next.ticket]).get(next.ticket);
  if (issue?.typename !== "Issue") return { next: { ...next, text: null } };
  const { title, body, brief, comments, otherText } = readText(issue, run.repository.split("/")[0]);
  return { next: { ...next, text: { title, body, brief, comments } }, otherText };
}

// What was there before stays, though its author may have deleted it since.
function keepOtherText(ticket, texts) {
  const kept = (ticket.otherText ?? []).map((text) => JSON.stringify(text));
  ticket.otherText = [...(ticket.otherText ?? []), ...texts.filter((text) => !kept.includes(JSON.stringify(text)))];
}

// Saves a changed run and gives its next action. It is answered first: when GitHub fails here, nothing
// is saved, and the same can be reported again.
function answerAndSave(record, run, { github, now, began }) {
  // As it will be read back, so that `next` gives the same answer later.
  const saved = JSON.parse(JSON.stringify({ ...run, updatedAt: now().toISOString() }));
  const answered = answer(saved, github);
  if (answered.otherText) keepOtherText(saved.tickets.find((ticket) => ticket.number === answered.next.ticket), answered.otherText);
  saveRun(record, saved, began);
  return { saved, answered };
}

// The merge a halt is about: the watched one for a failed release or deploy, and the run's last for a
// red `main`. After a resume neither need be the last on the list.
function blamedMerge(run, why, number) {
  if (["release-failed", "deploy-failed"].includes(why)) return run.tickets.find((entry) => entry.number === number);
  if (why !== "main-red") return null;
  return run.tickets.filter((entry) => entry.state === "landed").reduce((last, entry) => (last?.mergedAt > entry.mergedAt ? last : entry), null);
}

function halt({ run, now }, why, reason, evidence, ticket = null) {
  const merged = blamedMerge(run, why, ticket);
  const lastMerge = merged ? { ticket: merged.number, pr: merged.pr, mergeCommit: merged.mergeCommit, revert: merged.revert } : null;
  run.halted = { why, reason, evidence, ticket, at: now().toISOString(), lastMerge };
}

const ASIDE = ["parked", "held"];

// What was still wrong with a ticket that goes no further, kept for the report.
const leaveProblems = ({ problems = [], unfixed = [] }) => ({ problems: [], unfixed: problems.length > 0 ? problems : unfixed });

const leaveOut = (ticket, reason) => Object.assign(ticket, { state: "left out", reason, ...leaveProblems(ticket) });

const sayDependence = (on) => `it depends on #${on.number}, which is ${on.state}`;

function setAside(ticket, on) {
  Object.assign(ticket, { state: "parked", why: "set-aside", ...leaveProblems(ticket), dependsOn: on.number, reason: sayDependence(on) });
}

// Set aside what depends on a parked or held ticket, and what depends on that: blockers come first in
// the list, so one pass reaches them all.
function setDependentsAside(run) {
  for (const ticket of run.tickets.filter((entry) => entry.state === "waiting")) {
    const on = run.tickets.find((entry) => ASIDE.includes(entry.state) && ticket.blockedBy.includes(entry.number));
    if (on) setAside(ticket, on);
  }
}

function park(context, why, reason) {
  const { run, ticket } = context;
  Object.assign(ticket, { state: "parked", why, reason, ...leaveProblems(ticket) });
  setDependentsAside(run);
  run.parksInARow.push(ticket.number);
  if (run.parksInARow.length < MAX_PARKS) return;
  halt(
    context,
    "two-parks",
    `${run.parksInARow.map((number) => `#${number}`).join(" and ")} were parked one after the other, each for a reason of its own`,
    run.parksInARow.map((number) => `#${number}: ${run.tickets.find((entry) => entry.number === number).reason}`).join("\n"),
  );
}

// Ends the work on a ticket that was read again when it is not ready any more, or waits on one that was
// parked or held.
function stopUnready(context, { reasons, dependsOn }) {
  if (reasons.length > 0) park(context, "not-ready", reasons.join("; "));
  else if (dependsOn.length > 0) {
    // The owner may have added one since the run began.
    context.ticket.blockedBy = [...new Set([...context.ticket.blockedBy, ...dependsOn.map((on) => on.number)])];
    setAside(context.ticket, dependsOn[0]);
    setDependentsAside(context.run);
  }
}

function refuseMerge(context) {
  const { run, ticket, options } = context;
  // The pull request that was landing stays open: nothing may offer a merge again.
  const landing = run.tickets.find((entry) => entry.state === "landing");
  if (landing) landing.state = "open";
  halt(context, "merge-refused", ticket.pr ? `the merge of #${ticket.pr} was refused` : "a merge was refused", toldBy(options), ticket.number);
}

const toldBy = ({ text, problem }) => text ?? problem?.join("\n") ?? "nothing more was said";

const MERGE_COMMAND =
  /\bgh(?:\.exe)?\s+(?:-\S+(?:\s+[^-\s]\S*)?\s+)*pr\s+(?:-\S+(?:\s+[^-\s]\S*)?\s+)*merge\b|\/pulls\/[^/\s]+\/merge\b|\b(?:mergePullRequest|enablePullRequestAutoMerge)\b/;

// Whether an event tells of a refused merge under another name. The agent has to answer that, since
// reading it out of a report's words missed some and saw others that were none. Only a denied command
// that merges is known for what it is, whatever the answer.
function tellsOfRefusedMerge(name, options) {
  if (options["merge-refused"] === "yes") return true;
  if (name !== "denied" && options.why !== "denied") return false;
  // As a shell reads it: a continued line is one line, and quotes are no part of a word.
  return MERGE_COMMAND.test(options.text.replace(/[\\`]\n/g, " ").replace(/["']/g, ""));
}

function readPull(github, number) {
  const { viewer, repository } = github(PULL_QUERY, { number });
  if (!repository.pullRequest) throw new DeliverError(`there is no pull request #${number}`);
  return { ...repository.pullRequest, viewer: viewer.login, main: repository.defaultBranchRef.name };
}

function pullNumber(given) {
  if (!/^#?[1-9]\d*$/.test(given)) throw new DeliverError(`--pr takes a pull request's number; got ${given}`);
  return Number(given.replace("#", ""));
}

function checkSha(head) {
  if (!/^[0-9a-f]{40}$/i.test(head)) throw new DeliverError(`--head takes the full 40-character sha of the commit; got ${head}`);
}

// Why the run cannot have opened a pull request for the ticket, a Dependabot one included, or null.
function whyNotOwn(pull, ticket) {
  // GitHub numbers them in order, so this also catches one that was closed then and reopened since.
  if (!(pull.number > ticket.newestPull)) return `was opened before this run started #${ticket.number}`;
  if (pull.state !== "OPEN") return `is ${pull.state.toLowerCase()}`;
  if (pull.isCrossRepository) return "comes from a fork";
  if (!pull.author || !same(pull.author.login, pull.viewer)) return `was opened by ${nameOf(pull.author)}, not by this run`;
  if (pull.baseRefName !== pull.main) return `goes to ${pull.baseRefName}, not ${pull.main}`;
  return namesIssue(pull, ticket.number) ? null : `names #${ticket.number} in neither its branch nor its body`;
}

// Refuses a pull request that is not the run's own, or not at the head given.
function checkOwnPull(pull, ticket, head = pull.headRefOid) {
  const why = whyNotOwn(pull, ticket) ?? (same(pull.headRefOid, head) ? null : `is not at ${head}: its head is ${pull.headRefOid}`);
  if (why) throw new DeliverError(`pull request #${pull.number} ${why}`);
}

const mergedElsewhere = (pull) => (pull.baseRefName === pull.main ? null : `was merged into ${pull.baseRefName}, not ${pull.main}`);

// How a pull request ended other than by landing, or null.
function whyDropped(pull) {
  if (pull.state === "MERGED") return mergedElsewhere(pull);
  return pull.state === "CLOSED" ? "was closed without being merged" : null;
}

function recordMerge(ticket, { number, mergeCommit, mergedAt }) {
  if (!mergeCommit) throw new DeliverError(`GitHub does not give #${number}'s merge commit yet: report it again in a moment`);
  const { oid, parents } = mergeCommit;
  // One that was held or parked no longer is.
  Object.assign(ticket, { state: "landed", why: undefined, reason: undefined, settled: false, mergedAt, mergeCommit: oid, revert: `git revert ${parents.totalCount > 1 ? "-m 1 " : ""}${oid}`, ...leaveProblems(ticket) });
}

// GitHub lists no more than 3000 files of a pull request.
const FILES_PER_PAGE = 100;
const FILE_PAGES = 30;

// The paths of each file a pull request changes. GraphQL does not give a renamed file's old one, so
// this is REST.
function readFiles(rest, repository, number) {
  const files = [];
  for (let page = 1; page <= FILE_PAGES; page += 1) {
    const read = rest(`repos/${repository}/pulls/${number}/files?per_page=${FILES_PER_PAGE}&page=${page}`);
    files.push(...read.map((file) => [file.previous_filename, file.filename].filter(Boolean)));
    if (read.length < FILES_PER_PAGE) break;
  }
  return files;
}

// A ticket's pull request with the held paths it changes. The files are read first, so that a push
// while they are read shows in the head.
function readPullAndHolds({ run, ticket, github, rest }) {
  const files = readFiles(rest, run.repository, ticket.pr);
  const pull = readPull(github, ticket.pr);
  const { unlessLifted, always, ownLimits: limits } = run.held;
  const holds = [];
  for (const { pattern, reason } of [...limits, ...always, ...unlessLifted.filter((entry) => !entry.lifted)]) {
    const regex = heldRegex(pattern, "Held paths");
    const paths = files.flat().filter((file) => holdsPath(regex, file));
    if (paths.length > 0) holds.push({ pattern, reason, paths });
  }
  // A held path could be among the ones not listed.
  if (files.length !== pull.changedFiles) holds.push({ pattern: null, reason: `GitHub lists ${files.length} changed files and counts ${pull.changedFiles}, so which it changes is not certain`, paths: [] });
  return { pull, holds, text: holds.length > 0 ? sayHolds(holds) : null };
}

const SHOWN_PATHS = 5;

function sayHolds(holds) {
  const say = ({ reason, paths }) => {
    if (paths.length === 0) return reason;
    const more = paths.length > SHOWN_PATHS ? ` and ${paths.length - SHOWN_PATHS} more` : "";
    return `it changes ${paths.slice(0, SHOWN_PATHS).join(", ")}${more} ${inBrackets(reason)}`;
  };
  return holds.map(say).join("; ");
}

const BEFORE_ITS_TURN = "before the run reached it";

// Why there is no ticket to work on any more, or null. `when` words a close.
function whyGone(issue, when) {
  if (issue?.typename !== "Issue") return "there is no issue with that number any more";
  return issue.state === "OPEN" ? null : `it was closed ${when}`;
}

// The ticket as it is now: gone or closed, or its text and whatever keeps it from being worked on,
// other than the run's own pull request for it.
function rereadTicket(github, main, run, number, { ownPull, when = BEFORE_ITS_TURN } = {}) {
  const issue = readIssues(github, [number]).get(number);
  const gone = whyGone(issue, when);
  if (gone) return { gone };
  const pulls = readPages((after) => github(PULLS_QUERY, { after }).repository.pullRequests);
  const newestPull = github(NEWEST_PULL_QUERY).repository.pullRequests.nodes[0]?.number ?? 0;
  const { otherText, inText, reasons, title, route } = readCandidate(issue, main, pulls, ownPull);
  if (issue.subIssues.nodes.some((ref) => ref.state === "OPEN")) reasons.push("it has child tickets now, which are not on the run's list");
  const issues = readIssues(github, [...new Set([...run.specs, ...inText])]);
  const specs = new Map(run.specs.map((spec) => [spec, (issues.get(spec)?.subIssues?.nodes ?? []).filter((ref) => ref.state === "OPEN")]));
  const stateHere = (ref) => (same(ref.repository.nameWithOwner, main.repo) ? run.tickets.find((entry) => entry.number === ref.number)?.state : undefined);
  const blockers = openBlockers(issue, inText, { issues, specs, repo: main.repo });
  const aside = blockers.filter((ref) => ASIDE.includes(stateHere(ref)));
  for (const ref of blockers.filter((entry) => !aside.includes(entry))) {
    reasons.push(same(ref.repository.nameWithOwner, main.repo) ? `it is blocked by #${ref.number}, which is open` : BLOCKED_ELSEWHERE);
  }
  return { otherText, title, route, newestPull, reasons: [...new Set(reasons)], dependsOn: aside.map((ref) => run.tickets.find((entry) => entry.number === ref.number)) };
}

const UNMERGED = ["implementing", "preparing", "fixing", "open", "landing"];
const YES_NO = ["yes", "no"];

// Each event: the stages it can happen at, the options it needs and those it may take, and what it
// changes. It is about the ticket the run is at, or any on its list with `anyTicket`, or the run itself,
// naming none, with `ofRun`. One with no stages is a note for the report, taken at any time.
const EVENTS = {
  started: {
    from: ["waiting"],
    apply(context) {
      const { run, ticket, github, cwd } = context;
      const main = readMain(github);
      const refusal = mainRefusal(main.branch, main.history);
      if (refusal?.red) return halt(context, "main-red", `${main.branch} is red`, refusal.reason);
      if (refusal) return { next: { ...nextAction(run), action: "wait", reason: refusal.reason } };
      const read = rereadTicket(github, main, run, ticket.number);
      if (read.gone) return void leaveOut(ticket, read.gone);
      const { otherText, title, route, newestPull } = read;
      // One that was set aside while under way goes on from its branch, and its problems are looked for again.
      Object.assign(ticket, { title, route, otherText, newestPull, oldBranches: ticket.oldBranches ?? branchesFor(cwd, ticket.number) });
      stopUnready(context, read);
      if (ticket.state !== "waiting") return;
      Object.assign(ticket, { state: "implementing", unfixed: undefined });
      ticket.branch = branchOf(cwd, main, ticket);
    },
  },
  opened: {
    from: ["implementing"],
    needs: ["pr"],
    apply({ ticket, options, github, cwd }) {
      const pull = readPull(github, pullNumber(options.pr));
      checkOwnPull(pull, ticket);
      // Someone may have pushed already, and only what is on the branch here is known to be the run's.
      const head = isIn(cwd, pull.headRefOid, `refs/heads/${pull.headRefName}`) ? pull.headRefOid : undefined;
      Object.assign(ticket, { state: "open", pr: pull.number, branch: pull.headRefName, head });
    },
  },
  // A red check, a conflict or a review finding, by a name to be used again if it comes back.
  problem: {
    from: UNMERGED,
    needs: ["problem", "merge-refused"],
    choices: { "merge-refused": YES_NO },
    apply(context) {
      const { run, ticket, options } = context;
      // Taken quietly, a fix that failed would never count.
      const again = options.problem.filter((name) => ticket.problems?.includes(name));
      if (again.length > 0) throw new DeliverError(`${again.join(", ")} already waits for a fix. If one was tried, report fixed first, then the problem again.`);
      ticket.problems = [...(ticket.problems ?? []), ...new Set(options.problem)];
      const fixes = fixesOf(run, ticket);
      const worn = options.problem.find((name) => fixes.filter((entry) => entry.problems.includes(name)).length >= MAX_FIXES);
      if (worn) return park(context, "same-problem", `${worn} survived ${MAX_FIXES} fixes`);
      if (fixes.length >= MAX_ROUNDS) return park(context, "rounds", `it has had ${MAX_ROUNDS} rounds of fixes, and still has: ${ticket.problems.join(", ")}`);
      if (ticket.state === "landing") ticket.state = "open";
    },
  },
  // Check before fast-forwarding. Afterwards the branch here would vouch for the incoming commit.
  "prepare-fix": {
    from: ["preparing"],
    needs: ["head"],
    apply(context) {
      const pull = verifiedPull(context);
      if (pull) context.ticket.fixHead = pull.headRefOid;
    },
  },
  fixed: {
    from: ["fixing"],
    needs: ["text"],
    apply({ ticket, entry }) {
      delete ticket.fixHead;
      entry.problems = ticket.problems;
      ticket.problems = [];
    },
  },
  // Every check passed at this head, and every review comment was fixed or answered. Only this head is
  // granted, so one the run made while landing is reported in turn, and nobody else's push gets in.
  green: {
    from: ["open", "landing"],
    needs: ["head"],
    apply(context) {
      const pull = verifiedPull(context);
      if (pull) Object.assign(context.ticket, { state: "landing", head: pull.headRefOid });
    },
  },
  // Its checks are green and its comments dealt with, or it would not be landing.
  held: {
    from: ["landing"],
    needs: ["merge-refused"],
    takes: ["text"],
    choices: { "merge-refused": YES_NO },
    apply(context) {
      const { run, ticket, options } = context;
      const { pull, text } = readPullAndHolds(context);
      if (pull.state !== "OPEN") throw new DeliverError(`pull request #${ticket.pr} is ${pull.state.toLowerCase()}, so it cannot be held`);
      checkOwnPull(pull, ticket, ticket.head);
      const reasons = [...new Set([text, options.text].filter(Boolean))];
      if (reasons.length === 0) throw new DeliverError(`#${ticket.pr} changes no held path. When the merging guide leaves it to the user, say so with --text or --text-file`);
      Object.assign(ticket, { state: "held", reason: reasons.join("; ") });
      setDependentsAside(run);
      run.parksInARow = [];
    },
  },
  // By this run while landing, or by someone else before it got there.
  merged: {
    from: ["open", "landing"],
    apply({ run, ticket, github }) {
      const pull = readPull(github, ticket.pr);
      if (pull.state !== "MERGED") throw new DeliverError(`pull request #${ticket.pr} is ${pull.state.toLowerCase()}, not merged`);
      const elsewhere = mergedElsewhere(pull);
      if (elsewhere) throw new DeliverError(`pull request #${ticket.pr} ${elsewhere}`);
      recordMerge(ticket, pull);
      run.parksInARow = [];
    },
  },
  // Its release and its deploys are done, and good.
  settled: {
    from: ["merged"],
    apply({ ticket }) {
      ticket.settled = true;
    },
  },
  park: {
    from: ["waiting", ...UNMERGED],
    needs: ["why", "text", "merge-refused"],
    choices: { why: ["decision", "maintainer", "denied", "disagreement", "thread"], "merge-refused": YES_NO },
    apply: (context) => park(context, context.options.why, context.options.text),
  },
  "merge-refused": { from: Object.keys(ACTIONS), anyTicket: true, needs: ["text"], apply: refuseMerge },
  "release-failed": {
    from: ["merged"],
    needs: ["text"],
    apply: (context) => halt(context, "release-failed", `the release of #${context.ticket.pr} failed`, context.options.text, context.ticket.number),
  },
  "deploy-failed": {
    from: ["merged"],
    needs: ["text"],
    apply: (context) => halt(context, "deploy-failed", `a deploy of #${context.ticket.pr} failed`, context.options.text, context.ticket.number),
  },
  "main-red": { from: Object.keys(ACTIONS), ofRun: true, needs: ["text"], apply: (context) => halt(context, "main-red", "main is red", context.options.text) },
  bump: {
    from: UNMERGED,
    needs: ["level"],
    takes: ["version", "text"],
    choices: { level: ["minor", "major"] },
    apply(context) {
      const { run, ticket, options, entry } = context;
      entry.made = options.level !== "major" || run.answers[`major:${ticket.number}`] === true;
      if (entry.made) return;
      park(context, "major-bump", "it needs a major version bump, which was not approved when the run started");
    },
  },
  companion: {
    anyTicket: true,
    needs: ["commit"],
    takes: ["text"],
    apply({ options }) {
      if (!/^[0-9a-f]{7,40}$/i.test(options.commit)) throw new DeliverError(`--commit takes a commit's sha; got ${options.commit}`);
    },
  },
  comment: {
    anyTicket: true,
    needs: ["url", "how"],
    takes: ["text"],
    choices: { how: ["fixed", "answered"] },
    apply({ options }) {
      if (options.how === "answered" && !options.text) throw new DeliverError("comment --how answered needs --text or --text-file: the reason given");
    },
  },
  denied: { anyTicket: true, needs: ["text", "merge-refused"], choices: { "merge-refused": YES_NO }, apply() {} },
};

// An event's options as given, checked against what it takes.
function eventOptions(name, { session: _session, ticket, ...given }, cwd) {
  const { needs = [], takes = [], choices = {}, ofRun = false } = EVENTS[name];
  const denial = name === "denied" || (name === "park" && given.why === "denied");
  const options = { ...given };
  if (given["text-file"] !== undefined) {
    if (given.text !== undefined) throw new DeliverError("give --text or --text-file, not both");
    options.text = readLocal(path.resolve(cwd, given["text-file"]));
    if (options.text === null) throw new DeliverError(`--text-file ${given["text-file"]} could not be read`);
    delete options["text-file"];
  }
  if (options.text !== undefined) options.text = options.text.replaceAll("\r\n", "\n").trim();
  if (options.problem) options.problem = options.problem.map((problem) => problem.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean);
  const allowed = [...needs, ...takes];
  if (denial) allowed.push("retried");
  const extra = [...Object.keys(options).filter((option) => !allowed.includes(option)), ...(ofRun && ticket !== undefined ? ["ticket"] : [])];
  if (extra.length > 0) throw new DeliverError(`${name} does not take ${extra.map((option) => `--${option}`).join(", ")}`);
  const lacking = [...(ofRun || ticket !== undefined ? [] : ["ticket"]), ...needs.filter((option) => !options[option]?.length)];
  if (lacking.length > 0) throw new DeliverError(`${name} needs ${lacking.map((option) => (option === "text" ? "--text or --text-file" : `--${option}`)).join(", ")}`);
  for (const [option, values] of Object.entries(choices)) {
    if (!values.includes(options[option])) throw new DeliverError(`--${option} takes one of: ${values.join(", ")}`);
  }
  // A refused merge must halt even if the worker did not say whether it retried.
  if (denial && !tellsOfRefusedMerge(name, options)) {
    if (!options.retried) throw new DeliverError(`${name} needs --retried yes|no`);
    if (!YES_NO.includes(options.retried)) throw new DeliverError("--retried takes one of: yes, no");
  }
  return options;
}

const githubOf = ({ repository }, graphql) => {
  const [owner, name] = repository.split("/");
  return (query, variables = {}) => graphql(query, { owner, name, ...variables });
};

function event(record, { positionals: [name, ...more], values }, { cwd, now, graphql, rest }) {
  if (!Object.hasOwn(EVENTS, name ?? "") || more.length > 0) throw new DeliverError(`event takes one of: ${Object.keys(EVENTS).join(", ")}`);
  if (!values.session) throw new DeliverError("event needs --session <id>");
  const run = ownRun(record, values.session);
  const began = JSON.stringify(run);
  const { from, ofRun, apply } = EVENTS[name];
  if (run.halted && from) throw new DeliverError(`The run halted: ${run.halted.reason}. It takes no more moves: report, then end it.`);
  const options = eventOptions(name, values, cwd);
  const ticket = ofRun ? null : eventTicket(run, name, values.ticket.replace("#", ""));
  const github = githubOf(run, graphql);
  const { problem, ...fields } = options;
  const entry = { event: name, ...(ticket ? { ticket: ticket.number } : {}), ...fields, ...(problem ? { problems: problem } : {}) };
  const context = { run, ticket, options, github, rest, now, entry, cwd, began };
  if (!run.halted && tellsOfRefusedMerge(name, options)) refuseMerge(context);
  else if (!run.halted && options.retried === "yes") {
    halt(context, "denied-retry", "a refused operation was attempted again", options.text, ticket.number);
  } else {
    const result = apply(context);
    // Waiting is no event: nothing happened yet.
    if (result?.next) return result;
  }
  run.log.push(entry);
  return answerAndSave(record, run, context).answered;
}

// The ticket an event is about, which has to be the one the run is at unless any will do.
function eventTicket(run, name, number) {
  const { from, anyTicket } = EVENTS[name];
  if (anyTicket) {
    const named = run.tickets.find((entry) => String(entry.number) === number);
    if (!named) throw new DeliverError(`#${number} is not on the run's list`);
    return named;
  }
  const ticket = currentTicket(run);
  if (String(ticket?.number) !== number) throw new DeliverError(`the run is at ${ticket ? `#${ticket.number}` : "its end"}, not #${number}`);
  if (!from.includes(stageOf(ticket))) {
    throw new DeliverError(`#${ticket.number} is ${stageOf(ticket)}, so ${name} cannot happen now. What can: ${nextAction(run).then.join(", ")}`);
  }
  return ticket;
}

// Whether the run may merge a pull request at this head. The only two answers are that it may and
// that it is held: whatever else stands in the way is an error, so nothing can be taken for a yes.
function grant(record, { values: { session, pr, head } }, { graphql, rest }) {
  const lacking = Object.entries({ session, pr, head }).filter(([, value]) => !value).map(([option]) => `--${option}`);
  if (lacking.length > 0) throw new DeliverError(`grant needs ${lacking.join(", ")}`);
  checkSha(head);
  const number = pullNumber(pr);
  const run = ownRun(record, session);
  if (run.halted) throw new DeliverError(`The run halted: ${run.halted.reason}. It merges nothing more.`);
  const ticket = run.tickets.find((entry) => entry.pr === number);
  if (!ticket) throw new DeliverError(`this run did not open pull request #${number} for a ticket on its list`);
  const stage = stageOf(ticket);
  if (stage !== "landing") throw new DeliverError(`#${ticket.number} is ${stage}, so #${ticket.pr} is not to be merged now`);
  if (!same(ticket.head, head)) throw new DeliverError(`pull request #${ticket.pr} was last reported green at ${ticket.head}, not at ${head}`);
  const { pull, holds, text } = readPullAndHolds({ run, ticket, github: githubOf(run, graphql), rest });
  checkOwnPull(pull, ticket, head);
  return { granted: holds.length === 0, ticket: ticket.number, pr: ticket.pr, head: pull.headRefOid, holds, text };
}

// ---------------------------------------------------------------------------------------------
// Resuming

// The pull request the run opened for a ticket without reporting it, or null: the newest that was
// merged, or else is open, or else was closed. Older ones than the ticket's start are not read. Only
// its branch tells it from one of the owner's own that mentions the ticket, so any other that is no
// longer open is told instead. One still open parks the ticket.
function findPull({ ticket: { number, newestPull }, github, notes }, main) {
  const recent = readPages((after) => {
    const { pageInfo, nodes } = github(RECENT_PULLS_QUERY, { after }).repository.pullRequests;
    return { nodes, pageInfo: { ...pageInfo, hasNextPage: pageInfo.hasNextPage && nodes.at(-1).number > newestPull } };
  });
  const own = recent.filter((pull) => pull.number > newestPull && !pull.isCrossRepository && pull.author && same(pull.author.login, main.viewer) && namesIssue(pull, number));
  const onBranch = own.filter((pull) => isBranchFor(pull.headRefName, number));
  const found = ["MERGED", "OPEN", "CLOSED"].map((state) => onBranch.find((pull) => pull.state === state)).find(Boolean);
  if (found) return found.number;
  for (const pull of own.filter((entry) => entry.state !== "OPEN")) {
    notes.push(`Pull request #${pull.number} names #${number} and was ${pull.state.toLowerCase()} since the run started that ticket. Its branch is not one of the ticket's, so it does not count as this run's: tell the user, who may know it as one.`);
  }
  return null;
}

// Whether a commit is in a branch or another commit, as far as this clone knows.
const isIn = (cwd, commit, tip) => tryGit(cwd, "merge-base", "--is-ancestor", commit, tip) !== null;

function verifiedPull(context) {
  const { ticket, options, github } = context;
  checkSha(options.head);
  const pull = readPull(github, ticket.pr);
  checkOwnPull(pull, ticket, options.head);
  if (knownHead(context, pull) !== null) return pull;
  parkChangedPull(context, pull);
  return null;
}

// A remote merge has the same parents whether the run or a teammate resolved it.
// Only the previously reported head or work on the run's local branch can vouch for it.
function knownHead({ ticket, cwd }, { headRefOid: head, headRefName }) {
  if (ticket.head && same(head, ticket.head)) return head;
  if (ticket.head && isIn(cwd, head, ticket.head)) return null;
  return isIn(cwd, head, `refs/heads/${headRefName}`) ? head : null;
}

// The branch a ticket was being worked on: the one checked out, or the newest with work of its own that
// was not there before the run started the ticket.
function branchOf(cwd, main, { number, oldBranches }) {
  const current = tryGit(cwd, "symbolic-ref", "--short", "HEAD");
  if (current && isBranchFor(current, number)) return current;
  const unmerged = `--no-merged=refs/remotes/origin/${main.branch}`;
  // Without `main` here to compare with, any of them will do.
  const which = tryGit(cwd, "for-each-ref", unmerged) === null ? [] : [unmerged];
  return branchesFor(cwd, number, ...which).find((branch) => !oldBranches.includes(branch));
}

// What the user should hear of a pull request that goes on: commits nobody reported, which may be
// theirs, since they push as the same account, and commits here that were never pushed, a fix perhaps.
function pullNotes(cwd, ticket, { number, headRefName, headRefOid, known }) {
  const ahead = tryGit(cwd, "rev-list", "--count", `${known}..refs/heads/${headRefName}`);
  return [
    ticket.head && !same(ticket.head, headRefOid) && `Pull request #${number} is at ${headRefOid}, and this run last reported ${ticket.head}. What came since is on its branch here, so it counts as the run's: review it like the rest.`,
    Number(ahead) > 0 && `${headRefName} here holds commits that pull request #${number} does not. Push them if they belong to it.`,
  ];
}

function parkChangedPull(context, pull, reason) {
  const detail = reason || `is at ${pull.headRefOid}, a commit that is not known to be this run's`;
  return park(context, "pull-changed", `pull request #${pull.number} ${detail}`);
}

// Corrects what the record says of a ticket's pull request, and returns the one to go on with, with the
// newest commit `known` to be the run's. None is returned when there is none, or when it decided what
// becomes of the ticket.
function correctPull(context, main) {
  const { run, ticket, github } = context;
  const number = ticket.pr ?? findPull(context, main);
  if (number === null) return null;
  const pull = readPull(github, number);
  Object.assign(ticket, { pr: number, branch: pull.headRefName });
  const dropped = whyDropped(pull);
  if (pull.state === "MERGED" && !dropped) {
    recordMerge(ticket, pull);
    run.parksInARow = [];
    return null;
  }
  const changed = dropped ?? whyNotOwn(pull, ticket);
  const known = changed ? null : knownHead(context, pull);
  if (known === null) {
    parkChangedPull(context, pull, changed);
    return null;
  }
  return { ...pull, known };
}

// Corrects the record for the ticket under way, and says what changed, or null when nothing did.
function correctTicket(context, main) {
  const { run, ticket, github, cwd } = context;
  const { pr: reported, state } = ticket;
  const isOver = () => !UNMERGED.includes(ticket.state);
  const pull = correctPull(context, main);
  if (isOver()) return sayOutcome(ticket);

  const { gone, otherText, title, route, ...read } = rereadTicket(github, main, run, ticket.number, { ownPull: ticket.pr, when: "while the run was down" });
  if (gone && pull) park(context, "not-ready", `${gone}, and pull request #${pull.number} is still open`);
  else if (gone) leaveOut(ticket, gone);
  else {
    Object.assign(ticket, { title, route });
    keepOtherText(ticket, otherText);
    stopUnready(context, read);
  }
  if (isOver()) return sayOutcome(ticket);

  if (!pull) {
    ticket.branch = branchOf(cwd, main, ticket);
    return null;
  }
  context.notes.push(...pullNotes(cwd, ticket, pull));
  delete ticket.fixHead;
  // One that was ready to land is looked at again, since its checks or comments may have changed.
  ticket.state = "open";
  if (reported === undefined) return `has pull request #${pull.number}, opened but never reported`;
  return state === "landing" ? `was ready to land: the checks and comments of pull request #${pull.number} are looked at again` : null;
}

function sayOutcome({ state, why, reason, pr }) {
  if (state === "landed") return `has landed: pull request #${pr} was merged`;
  return `is ${why === "set-aside" ? "set aside" : state}: ${reason}`;
}

// Corrects the record for the held and parked tickets whose pull request ended since, and returns what
// changed. Merged is what a hold waits for. One that was held and then dropped is parked, but not by the
// run, so it does not count towards the parks in a row.
function correctLeft({ run, github }) {
  const [landed, changes] = [[], []];
  for (const ticket of run.tickets.filter((entry) => ASIDE.includes(entry.state) && entry.pr)) {
    const pull = readPull(github, ticket.pr);
    const dropped = whyDropped(pull);
    if (pull.state === "MERGED" && !dropped) {
      recordMerge(ticket, pull);
      run.parksInARow = run.parksInARow.filter((number) => number !== ticket.number);
      landed.push(ticket.number);
    } else if (ticket.state === "held" && dropped) {
      Object.assign(ticket, { state: "parked", why: "pull-changed", reason: `pull request #${ticket.pr} ${dropped}` });
      for (const entry of setAsideFor(run, [ticket.number])) entry.reason = sayDependence(ticket);
    } else continue;
    changes.push(`#${ticket.number} ${sayOutcome(ticket)}`);
  }
  // Its branch may be far behind by now, and another ticket under way.
  for (const ticket of setAsideFor(run, landed).filter((entry) => entry.pr)) {
    ticket.reason = `it was set aside for #${ticket.dependsOn}, which has landed since. Its pull request #${ticket.pr} is left for the user`;
    changes.push(`#${ticket.number} stays set aside: ${ticket.reason}`);
  }
  return { changes, freed: freeSetAside(run) };
}

const setAsideFor = (run, numbers) => run.tickets.filter((ticket) => ticket.why === "set-aside" && numbers.includes(ticket.dependsOn));

// Lets what was set aside wait to be started again, unless something else still keeps it, and returns
// what may be free.
function freeSetAside(run) {
  const freed = run.tickets.filter((ticket) => ticket.why === "set-aside" && !ticket.pr);
  for (const ticket of freed) Object.assign(ticket, { state: "waiting", why: undefined, dependsOn: undefined, reason: undefined });
  setDependentsAside(run);
  return freed;
}

// Corrects the record to what is true now, and says what changed. A ticket that waits is only looked up:
// whether it is ready is judged when it starts.
function correctRecord(context, main) {
  const { run, github } = context;
  const { changes, freed } = correctLeft(context);
  const ticket = run.tickets.find((entry) => UNMERGED.includes(stageOf(entry)));
  if (ticket) {
    const change = correctTicket({ ...context, ticket }, main);
    if (change) changes.push(`#${ticket.number} ${change}`);
  }
  const waiting = run.tickets.filter((entry) => entry.state === "waiting");
  const issues = readIssues(github, waiting.map((entry) => entry.number));
  for (const entry of waiting) {
    const gone = whyGone(issues.get(entry.number), BEFORE_ITS_TURN);
    if (!gone) continue;
    leaveOut(entry, gone);
    changes.push(`#${entry.number} ${sayOutcome(entry)}`);
  }
  // Only now: the ticket under way may have been parked, and kept them.
  changes.push(...freed.filter((entry) => entry.state === "waiting").map((entry) => `#${entry.number} is no longer set aside`));
  return changes;
}

// This has to be the copy the run started with: the one in the checkout may be on a ticket's branch.
function checkHelper(helper) {
  if (!existsSync(helper)) {
    throw new DeliverError(`The run's own copy of this script, ${helper}, is gone, so the run cannot go on as it began. If the user agrees, end it with ${FORCE} and start a new one.`);
  }
  if (!readFileSync(helper).equals(readFileSync(fileURLToPath(import.meta.url)))) {
    throw new DeliverError(`This is not the script the run started with. Use the run's own copy for this and every later command: node "${helper}" resume <options>`);
  }
}

function checkoutRefusal(cwd, { checkout }) {
  // A folder left behind by a removed checkout holds nothing to go back to.
  if (!checkout || cloneOf(checkout) !== cloneOf(cwd) || realFolder(checkout) === realFolder(topFolder(cwd))) return null;
  return { id: "checkout", reason: `the run works in ${checkout}, where its branch and any uncommitted work are`, clear: "Open the session there, and resume it there." };
}

function resume(record, { values }, { cwd, now, graphql, rest, codexHome }) {
  checkHarness(values);
  if (!readRun(record).active) throw new DeliverError("No delivery run is on record in this clone: it ended, or none was started. There is nothing to resume; the user can start a new one.");
  const run = ownRun(record);
  if (run.halted) {
    throw new DeliverError(
      `The run halted, and a halted run is not resumed: ${run.halted.reason}. \`report\` gives what became of each ticket. Tell the user, and if they agree, end it with ${FORCE}. What is left takes a new run.`,
    );
  }
  const refuse = (...refusals) => {
    const found = refusals.filter(Boolean);
    if (found.length > 0) throw new DeliverError(`The run cannot be resumed here. ${sayRefusals(found)}`);
  };
  refuse(checkoutRefusal(cwd, run), ...sessionRefusals(cwd, values, codexHome));
  const helper = helperPath(record);
  checkHelper(helper);

  const github = githubOf(run, graphql);
  const main = readMain(github);
  // The owner may have taken back that runs merge here.
  refuse(guideRefusal(readGuide(github, main)));
  const began = JSON.stringify(run);
  const from = run.session;
  Object.assign(run, { session: values.session, checkout: topFolder(cwd), shell: deliveryShell(cwd) });
  const notes = [];
  const changes = correctRecord({ run, github, rest, now, cwd, notes }, main);
  run.log.push({ event: "resumed", at: now().toISOString(), from, changes });
  // Read before anything is saved, so that a failure here leaves the run where it was.
  const companion = companionState(cwd, main.settings.get("workspace.md"));
  const unfinished = [treeRefusal(cwd), companion.refusal].filter(Boolean).map(({ reason }) => `${reason}. It may be this run's unfinished work: look at it before discarding anything.`);
  const red = mainRefusal(main.branch, main.history);
  notes.push(...unfinished, companion.note);
  if (red?.red && !run.halted) halt({ run, now }, "main-red", `${main.branch} is red`, red.reason);
  const { saved, answered } = answerAndSave(record, run, { github, now, began });
  return { resumed: true, from, helper, run: saved, changes, notes: notes.filter(Boolean), ...answered };
}

function next(record, _args, { graphql }) {
  const run = ownRun(record);
  return answer(run, githubOf(run, graphql));
}

// What the final report is written from.
function factsOf(run) {
  const list = (state, more, among = () => true) =>
    run.tickets.filter((ticket) => ticket.state === state && among(ticket)).map((ticket) => ({ number: ticket.number, title: ticket.title, url: ticket.url, pr: ticket.pr, ...more(ticket) }));
  const notes = (name) => logged(run, name).map(({ event: _event, ...note }) => note);
  const denied = refusalsOf(run);
  const bumps = (made) => notes("bump").flatMap(({ made: was, ...bump }) => (was === made ? [bump] : []));
  const isAside = (ticket) => ticket.why === "set-aside";
  // Seldom any: these tickets mostly ended without being worked on, or with nothing left to fix.
  const left = ({ unfixed = [] }) => (unfixed.length > 0 ? { problems: unfixed } : {});
  const unreached = run.halted ? `the run halted first: ${run.halted.reason}` : "the run had not reached it";
  return {
    repository: run.repository,
    startedAt: run.startedAt,
    finished: !run.halted && !currentTicket(run),
    halted: run.halted ?? null,
    landed: list("landed", ({ mergeCommit, settled, ...ticket }) => ({ mergeCommit, settled, ...left(ticket) })),
    held: list("held", ({ reason }) => ({ reason })),
    parked: list("parked", ({ why, reason, unfixed = [] }) => ({ why, reason, problems: unfixed }), (ticket) => !isAside(ticket)),
    setAside: list("parked", ({ dependsOn, reason, ...ticket }) => ({ dependsOn, reason, ...left(ticket) }), isAside),
    leftOut: [...run.leftOut, ...list("left out", ({ reason, ...ticket }) => ({ reasons: [reason], ...left(ticket) }))],
    unfinished: ["implementing", "open", "landing"].flatMap((state) => list(state, ({ problems = [] }) => ({ state, problems }))),
    neverStarted: list("waiting", () => ({ reason: unreached })),
    bumps: bumps(true),
    bumpsNotMade: bumps(false),
    companionCommits: notes("companion"),
    fixes: notes("fixed"),
    comments: notes("comment"),
    resumed: notes("resumed"),
    denied,
    otherText: run.tickets.flatMap((ticket) => ticket.otherText ?? []),
  };
}

const report = (record) => factsOf(ownRun(record));

function proveGuard() {
  throw new DeliverError("The guard is not on: it would have denied this command. Do not start a delivery run.");
}

const COMMANDS = { plan, start, resume, next, event, grant, report, end, status: readRun, "prove-guard": proveGuard };
const TEXT = { type: "string" };
const SESSION = { harness: TEXT, session: TEXT, "permission-mode": TEXT, guarded: TEXT };
const PREFLIGHT = { repo: TEXT, ...SESSION };
const OPTIONS = {
  plan: PREFLIGHT,
  start: { ...PREFLIGHT, preview: TEXT, answers: TEXT },
  resume: SESSION,
  event: {
    session: TEXT, ticket: TEXT, pr: TEXT, head: TEXT, problem: { type: "string", multiple: true }, why: TEXT, "merge-refused": TEXT, level: TEXT,
    version: TEXT, commit: TEXT, url: TEXT, how: TEXT, text: TEXT, "text-file": TEXT, retried: TEXT,
  },
  grant: { session: TEXT, pr: TEXT, head: TEXT },
  end: { session: TEXT, force: { type: "boolean" } },
};

export function runCommand(
  argv,
  { cwd = process.cwd(), now = () => new Date(), graphql = ghGraphql, rest = ghRest, codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex") } = {},
) {
  const [name, ...args] = argv;
  if (!Object.hasOwn(COMMANDS, name ?? "")) {
    throw new DeliverError(`Expected one of: ${Object.keys(COMMANDS).join(", ")}`);
  }
  const parsed = parseArgs({ args, options: OPTIONS[name] ?? {}, allowPositionals: ["plan", "start", "event"].includes(name) });
  try {
    const record = name === "prove-guard" ? null : recordPath(cwd);
    return COMMANDS[name](record, parsed, { cwd, now, graphql, rest, codexHome });
  } catch (error) {
    if (name !== "plan" || !(error instanceof GitPermissionError)) throw error;
    const refusal = { id: "git-permission", reason: error.message, clear: "Have the user review the required access." };
    return { ready: false, refusals: [refusal], leftOut: [], order: null };
  }
}

function cli() {
  try {
    console.log(JSON.stringify(runCommand(process.argv.slice(2)), null, 2));
  } catch (error) {
    console.log(JSON.stringify({ error: error.message }, null, 2));
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) cli();
