import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  TRAILER,
  inertTitle,
  insertSections,
  isStampCommit,
  main,
  mergeCategories,
  parseArgs,
  prTitleEntry,
  renderSection,
  salvageFragment,
  updateFooter,
} from "./stamp-changelog.mjs";
import { main as check, parseFragment } from "./check-changelog.mjs";
import { main as predict } from "./next-version.mjs";

const changelog = `# Changelog

## [Unreleased]

No unreleased changes.

## [1.2.0] - 2026-11-01

### Added

- The first thing.
`;

test("parses --dry-run and --notes-dir, and rejects anything else", () => {
  assert.deepEqual(parseArgs([]), { dryRun: false, notesDir: null });
  assert.deepEqual(parseArgs(["--dry-run", "--notes-dir", "out"]), { dryRun: true, notesDir: "out" });
  assert.throws(() => parseArgs(["--notes-dir"]), /requires a value/);
  assert.throws(() => parseArgs(["--push"]), /Unknown argument/);
});

test("product release arguments accept only full SHA-1 and SHA-256 commit IDs", () => {
  for (const width of [40, 64]) {
    const base = "a1".repeat(width / 2);
    const merge = "f0".repeat(width / 2);
    const options = parseArgs(["--baseline", base, "--dependency-merge", merge]);
    assert.equal(options.baseline, base);
    assert.deepEqual(options.dependencies, new Set([merge]));
    for (const flag of ["--baseline", "--dependency-merge"]) {
      for (const invalid of [base.slice(1), base + "0", "x" + base.slice(1), base.slice(1) + "x"]) {
        assert.throws(() => parseArgs([flag, invalid]), /needs a full commit SHA/);
      }
    }
  }
});

test("a stamp commit has the stamp subject and ends in the trailer", () => {
  assert.equal(isStampCommit(`chore(release): v1.2.1 [skip ci]\n\n${TRAILER}\n`), true);
  assert.equal(isStampCommit(`chore(release): v1.2.1, v1.2.2 [skip ci]\r\n\r\n${TRAILER}\r\n`), true);
  assert.equal(isStampCommit("chore(release): cut 1.3.0 — the new line\n"), false);
  // A squash commit quoting a stamp commit among the PR's commits is a merge to release.
  const squash = `Add a (#21)\n\n* chore(release): v1.2.1 [skip ci]\n\n${TRAILER}\n\n* Add a\n`;
  assert.equal(isStampCommit(squash), false);
});

test("a malformed fragment is salvaged under Changed, never blocking a release", () => {
  assert.deepEqual([...salvageFragment("\uFEFF## [1.2.1]\n\n- X.\n  more\n")], [
    ["Changed", ["- X.", "  more"]],
  ]);
  assert.equal(salvageFragment("## Nothing\n\n"), null);
});

test("a PR title entry comes from a merge commit's body or a squash commit's subject", () => {
  assert.equal(
    prTitleEntry("Merge pull request #13 from o/dependabot/npm/vite\n\nBump vite from 7.1.2 to 7.1.4\n"),
    "- Bump `vite` from `7.1.2` to `7.1.4` (#13)",
  );
  assert.equal(prTitleEntry("Merge pull request #14 from o/x\n"), "- Merge pull request #14 from o/x (#14)");
  assert.equal(prTitleEntry("docs: fix a typo (#15)\r\n\r\nbody\r\n"), "- docs: fix a typo (#15)");
  assert.equal(prTitleEntry("Bump oxlint from 1.2.0 to 1.3.0 (#16)"), "- Bump `oxlint` from `1.2.0` to `1.3.0` (#16)");
});

// The stamp commit is `[skip ci]`, so a PR title's word that a spell check or a Markdown formatter
// rejects first fails on every later pull request (LeaseBook #802, `dotnet/aspnet`).
test("a PR title's dependency names and technical words go in code spans", () => {
  const cases = [
    ["build(deps): Bump dotnet/aspnet from `bfd912c` to `12b1135`", "build(deps): Bump `dotnet/aspnet` from `bfd912c` to `12b1135`"],
    ["chore(deps): bump @types/node from 26.1.0 to 26.2.0 in /web", "chore(deps): bump `@types/node` from `26.1.0` to `26.2.0` in `/web`"],
    ["Bump the npm-minor-and-patch group across 1 directory with 5 updates", "Bump the `npm-minor-and-patch` group across 1 directory with 5 updates"],
    ["Bumps oxlint, then the rest", "Bumps `oxlint`, then the rest"],
    ["Update Microsoft.OpenApi requirement from 2.12.0 to 2.13.0", "Update `Microsoft.OpenApi` requirement from `2.12.0` to `2.13.0`"],
    ["fix: keep (snake_case) names and a * b safe", "fix: keep (`snake_case`) names and a `*` b safe"],
    ["docs: point the notices at the shared-skills block", "docs: point the notices at the shared-skills block"],
    ["Fix #123 without touching its link", "Fix #123 without touching its link"],
    ["an unmatched ` stays as it is: foo/bar", "an unmatched ` stays as it is: foo/bar"],
  ];
  for (const [title, expected] of cases) assert.equal(inertTitle(title), expected, title);
  assert.equal(inertTitle(inertTitle(cases[1][0])), cases[1][1], "inertTitle is idempotent");
});

test("categories merge across fragments in Keep a Changelog's order, others last", () => {
  const merged = mergeCategories([
    parseFragment("### Fixed\n\n- A fix.\n\n### Notes\n\n- A note.\n").categories,
    parseFragment("### Added\n\n- A feature.\n  continued.\n\n### Fixed\n\n- Another fix.\n").categories,
  ]);
  assert.deepEqual([...merged.keys()], ["Added", "Fixed", "Notes"]);
  assert.deepEqual(merged.get("Fixed"), ["- A fix.", "- Another fix."]);
  assert.equal(
    renderSection({ version: "1.2.1", date: "2026-11-18", categories: merged }),
    "## [1.2.1] - 2026-11-18\n\n### Added\n\n- A feature.\n  continued.\n\n### Fixed\n\n- A fix.\n" +
      "- Another fix.\n\n### Notes\n\n- A note.\n",
  );
});

test("sections go below Unreleased, newest first, keeping CRLF endings", () => {
  const two = ["## [1.2.2] - 2026-11-18\n\n- Two.\n", "## [1.2.1] - 2026-11-18\n\n- One.\n"];
  const result = insertSections(changelog, two);
  assert.match(result, /No unreleased changes\.\n\n## \[1\.2\.2\][^]*- Two\.\n\n## \[1\.2\.1\][^]*- One\.\n\n## \[1\.2\.0\]/);
  const crlf = insertSections(changelog.replace(/\n/g, "\r\n"), two);
  assert.doesNotMatch(crlf, /[^\r]\n/);
  assert.equal(crlf.replace(/\r\n/g, "\n"), result);
  assert.match(insertSections("# Changelog\n\n## [1.0.0] - 2026-01-01\n", two), /^# Changelog\n\n## \[1\.2\.2\]/);
});

test("the link footer compares from the newest version, with a link for each new one", () => {
  const footer = `${changelog}\n[Unreleased]: https://g/o/r/compare/v1.2.0...HEAD\n[1.2.0]: https://g/o/r/releases/tag/v1.2.0\n`;
  const stamped = updateFooter(footer, ["1.2.1", "1.2.2"]);
  assert.match(
    stamped,
    /\[Unreleased\]: https:\/\/g\/o\/r\/compare\/v1\.2\.2\.\.\.HEAD\n\[1\.2\.2\]: https:\/\/g\/o\/r\/compare\/v1\.2\.1\.\.\.v1\.2\.2\n\[1\.2\.1\]: https:\/\/g\/o\/r\/compare\/v1\.2\.0\.\.\.v1\.2\.1\n\[1\.2\.0\]:/,
  );
  assert.equal(updateFooter(changelog, ["1.2.1"]), changelog);
});

function withRepository(run) {
  const root = mkdtempSync(path.join(tmpdir(), "stamp-changelog-"));
  const originalLog = console.log;
  const originalError = console.error;
  const printed = [];
  console.log = (line) => printed.push(String(line));
  console.error = () => {};
  try {
    return run(root, printed);
  } finally {
    console.log = originalLog;
    console.error = originalError;
    rmSync(root, { recursive: true, force: true });
  }
}

function write(root, rel, content) {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), content);
}

function git(root, ...args) {
  return execFileSync("git", ["-c", "core.quotePath=false", "-C", root, ...args], { encoding: "utf8" }).trim();
}

function repository(root) {
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "t");
  git(root, "config", "user.email", "t@example.com");
  git(root, "config", "commit.gpgsign", "false");
  git(root, "config", "tag.gpgsign", "false");
  write(root, "docs/agents/releases.md", "## Scheme\n\nstamp-on-tag\n\n## Version file\n\n`VERSION`\n");
  write(root, "VERSION", "1.2.0\n");
  write(root, "CHANGELOG.md", changelog);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  git(root, "tag", "-a", "v1.2.0", "-m", "Release v1.2.0");
}

// Merges a branch the way GitHub's merge button does: a merge commit naming the PR, the title as
// its body.
function mergePullRequest(root, number, branch, title, files) {
  git(root, "switch", "-q", "-c", branch);
  for (const [rel, content] of Object.entries(files)) write(root, rel, content);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", title);
  git(root, "switch", "-q", "main");
  git(root, "merge", "-q", "--no-ff", branch, "-m", `Merge pull request #${number} from o/${branch}`, "-m", title);
  return git(root, "rev-parse", "HEAD");
}

function products(root) {
  repository(root);
  for (const name of ["alpha", "beta"]) {
    const dir = path.join(root, "products", name);
    write(dir, "docs/agents/releases.md", "## Scheme\n\nstamp-on-tag\n\n## Version file\n\nVERSION\n");
    write(dir, "VERSION", "0.1.0\n");
    write(dir, "CHANGELOG.md", "# Changelog\n\n## [Unreleased]\n\n## Before migration\n\n## [0.1.0] - 2025-01-01\n");
  }
  git(root, "add", "-A");
  git(root, "commit", "-qm", "import");
  return git(root, "rev-parse", "HEAD");
}

function applications(root) {
  repository(root);
  write(root, "docs/agents/releases.md", "## Scheme\n\nstamp-on-tag products: alpha, beta\n\n## Product directory\n\napps\n");
  write(root, "CHANGELOG.md", "# Repository\n\n## 2026-01-01\n\n- Update CI.\n");
  for (const [name, version] of [["alpha", "1.1.0"], ["beta", "2.1.0"]]) {
    const dir = path.join(root, "apps", name);
    write(dir, "docs/agents/releases.md", "## Scheme\n\nstamp-on-tag\n\n## Version file\n\npackage.json\n");
    write(dir, "package.json", JSON.stringify({ version }));
    write(dir, "CHANGELOG.md", "# Changelog\n\n## [Unreleased]\n");
  }
  git(root, "add", "-A");
  git(root, "commit", "-qm", "apps");
  return git(root, "rev-parse", "HEAD");
}

test("application discovery isolates versions and rejects unknown selectors", () => {
  withRepository((root, printed) => {
    applications(root);
    git(root, "tag", "alpha/v1.1.5");
    predict(root, ["--product", "alpha"]);
    predict(root, ["--product", "beta"]);
    assert.deepEqual(printed, ["1.1.6", "2.1.0"]);
    assert.throws(() => predict(root), /--product/);
    assert.throws(() => predict(root, ["--product", "gamma"]), /Unknown product/);
    write(root, "docs/agents/releases.md", "## Product directory\n\n../apps");
    assert.throws(() => predict(root, ["--product", "alpha"]), /Invalid product directory/);
  });
});

test("application fragments and dated repository notes are independent", () => {
  withRepository((root) => {
    const base = applications(root);
    const validate = (name) => check(["--product", name, "--base", base, "--require-fragment"], root);
    write(root, "apps/alpha/changelog.d/app.md", "### Added\n\n- Alpha.\n");
    git(root, "add", "-A");
    assert.equal(validate("alpha"), 0);
    assert.equal(validate("beta"), 1);
    assert.equal(check(["--repository-notes"], root), 0);
    for (const heading of ["[1.2.3]", "2026-02-30", "Unreleased"]) {
      write(root, "CHANGELOG.md", `# Repository\n\n## ${heading}\n\n- CI.\n`);
      assert.equal(check(["--repository-notes"], root), 1);
    }
  });
});

test("application dependency fallback respects production scope and ignores development edits", () => {
  withRepository((root) => {
    const base = applications(root);
    const lock = (packages) => JSON.stringify({ lockfileVersion: 3, packages });
    const dev = { "node_modules/test": { version: "3", dev: true } };
    const tools = mergePullRequest(root, 1, "tools", "Update tests", {
      "package-lock.json": lock(dev),
      "apps/alpha/package.json": JSON.stringify({ version: "1.1.0", devDependencies: { test: "3" } }),
    });
    const prod = mergePullRequest(root, 2, "runtime", "Update runtime", {
      "package-lock.json": lock({ ...dev, "node_modules/runtime": { version: "4" } }),
    });
    const shared = mergePullRequest(root, 3, "shared", "Update shared", {
      "package.json": JSON.stringify({ dependencies: { shared: "2" } }),
    });
    for (const name of ["alpha", "beta"]) {
      const approved = name === "alpha" ? [tools, prod, shared] : [tools, shared];
      main(["--product", name, "--baseline", base, ...approved.flatMap((sha) => ["--dependency-merge", sha])], root);
    }
    assert.equal(git(root, "tag", "--points-at", tools), "");
    assert.equal(git(root, "tag", "--points-at", prod), "alpha/v1.1.0");
    assert.equal(git(root, "tag", "--points-at", shared), "alpha/v1.1.1\nbeta/v2.1.0");
  });
});

test("application batch preflights independent baselines and stamps once", () => {
  withRepository((root) => {
    const base = applications(root);
    const early = mergePullRequest(root, 1, "first", "First", {
      "apps/alpha/changelog.d/first.md": "### Added\n\n- First.\n",
      "apps/beta/changelog.d/import.md": "### Added\n\n- Imported.\n",
    });
    const both = mergePullRequest(root, 2, "both", "Both", {
      "apps/alpha/changelog.d/both.md": "### Added\n\n- Alpha.\n",
      "apps/beta/changelog.d/both.md": "### Added\n\n- Beta.\n",
    });
    const args = ["--product", "alpha", "--baseline", base, "--product", "beta", "--baseline"];
    assert.throws(() => main([...args, "0".repeat(40)], root), /first-parent/);
    assert.equal(git(root, "status", "--porcelain"), "");
    assert.equal(main([...args, early], root), 0);
    assert.equal(git(root, "rev-parse", "HEAD^"), both);
    assert.equal(git(root, "tag", "--points-at", early), "alpha/v1.1.0");
    assert.equal(git(root, "tag", "--points-at", both), "alpha/v1.1.1\nbeta/v2.1.0");
    assert.ok(isStampCommit(git(root, "log", "-1", "--format=%B")));
    assert.ok(existsSync(path.join(root, "apps/beta/changelog.d/import.md")));
    const head = git(root, "rev-parse", "HEAD");
    main([...args, early], root);
    assert.equal(git(root, "rev-parse", "HEAD"), head);
  });
});

test("product prediction uses only its own tag history", () => {
  withRepository((root, printed) => {
    products(root);
    git(root, "tag", "alpha/v0.1.8");
    git(root, "tag", "demo/v0.1.42");
    git(root, "tag", "v0.1.99");
    predict(root, ["--product", "alpha"]);
    predict(root, ["--product", "beta"]);
    assert.deepEqual(printed, ["0.1.9", "0.1.0"]);
    assert.throws(() => predict(root, ["--product", "../alpha"]));
  });
});

test("product validation requires distinct fragments and scoped backfills", () => {
  withRepository((root) => {
    const base = products(root);
    const validate = (product) => check(["--base", base, "--product", product, "--source", "src"], root);
    write(root, "shared/brand.svg", "new");
    const shared = ["--base", base, "--product", "beta", "--require-fragment"];
    assert.equal(check(shared, root), 1);
    write(root, "products/alpha/src/a", "a");
    write(root, "products/beta/src/b", "b");
    write(root, "products/alpha/changelog.d/a.md", "### Added\n\n- Alpha.\n");
    assert.equal(validate("alpha"), 0);
    assert.equal(validate("beta"), 1);
    write(root, "products/beta/changelog.d/b.md", "### Added\n\n- Beta.\n");
    assert.equal(validate("beta"), 0);
    assert.equal(check(shared, root), 0);
    write(root, "products/beta/CHANGELOG.md",
      "# Changelog\n\n## [Unreleased]\n\n## [0.1.0] - 2026-12-20\n\n## Before migration\n\n## [0.1.0] - 2025-01-01\n");
    git(root, "tag", "alpha/v0.1.0");
    assert.equal(validate("beta"), 1);
    git(root, "tag", "beta/v0.1.0");
    assert.equal(validate("beta"), 0);
  });
});

test("product stamping starts at the import boundary and resumes independently", () => {
  withRepository((root, printed) => {
    const base = products(root);
    const notes = path.join(root, ".git", "notes");
    const stamp = (name) => main(["--product", name, "--baseline", base, "--notes-dir", notes], root);
    const both = mergePullRequest(root, 1, "feat/both", "Both", {
      "products/alpha/changelog.d/both.md": "### Added\n\n- Alpha.\n",
      "products/beta/changelog.d/both.md": "### Changed\n\n- Beta.\n",
    });
    git(root, "tag", "gamma/v0.1.12", both);
    assert.throws(() => main(["--product", "alpha"], root));
    assert.throws(() => main(["--product", "alpha", "--baseline", "0".repeat(40)], root));
    stamp("alpha");
    assert.equal(git(root, "tag", "--list", "beta/*"), "");
    assert.ok(existsSync(path.join(root, "products/beta/changelog.d/both.md")));
    stamp("beta");
    const next = mergePullRequest(root, 2, "feat/a", "Again", {
      "products/alpha/changelog.d/again.md": "### Added\n\n- Again.\n",
    });
    stamp("beta");
    stamp("alpha");
    stamp("alpha");
    assert.deepEqual(printed, [`alpha/v0.1.0 ${both}`, `beta/v0.1.0 ${both}`, `alpha/v0.1.1 ${next}`]);
    assert.equal(git(root, "rev-parse", "beta/v0.1.0^{commit}"), both);
    assert.equal(readFileSync(path.join(notes, "alpha/v0.1.0.md"), "utf8"), "### Added\n\n- Alpha.\n");
    const beta = readFileSync(path.join(root, "products/beta/CHANGELOG.md"), "utf8");
    assert.match(beta, /- Beta\./);
    assert.match(beta, /## Before migration\r?\n\r?\n## \[0\.1\.0\] - 2025-01-01/);
    assert.doesNotMatch(beta, /Alpha|Again/);
    assert.equal(git(root, "status", "--porcelain"), "");
  });
});

test("product fallback routes only dependency merges touching the product", () => {
  withRepository((root, printed) => {
    const base = products(root);
    mergePullRequest(root, 1, "dependabot/help", "Update help", { "products/alpha/help.md": "Help" });
    mergePullRequest(root, 2, "dependabot/npm/site", "Bump site", { "site/package.json": "{}" });
    const bump = mergePullRequest(root, 3, "dependabot/npm/tool", "Bump tool", {
      "products/beta/package-lock.json": "{}",
    });
    for (const product of ["alpha", "beta"]) {
      main(["--product", product, "--baseline", base, "--dependency-merge", bump], root);
    }
    assert.deepEqual(printed, [`beta/v0.1.0 ${bump}`]);
    assert.match(readFileSync(path.join(root, "products/beta/CHANGELOG.md"), "utf8"), /Bump .*tool/);
  });
});

test("product comparison links retain their tag namespace", () => {
  const footer = "[Unreleased]: https://g/o/r/compare/alpha/v0.1.0...HEAD\n";
  assert.equal(updateFooter(footer, ["0.1.1"], "alpha/"),
    "[Unreleased]: https://g/o/r/compare/alpha/v0.1.1...HEAD\n" +
    "[0.1.1]: https://g/o/r/compare/alpha/v0.1.0...alpha/v0.1.1\n");
  assert.equal(updateFooter(footer, ["0.1.1"], "beta/"), footer);
});

test("stamps each untagged merge with its own version and tags the merge commit", () => {
  withRepository((root, printed) => {
    repository(root);
    const first = mergePullRequest(root, 12, "feat/x", "Add x", {
      "src/x.txt": "x\n",
      "changelog.d/feat-x.md": "### Added\n\n- X, for everyone.\n",
    });
    const second = mergePullRequest(root, 13, "dependabot/npm/vite", "Bump vite from 7.1.2 to 7.1.4", {
      "package-lock.json": "{}\n",
    });

    assert.equal(main(["--notes-dir", path.join(root, ".git", "notes")], root), 0);
    assert.deepEqual(printed, [`v1.2.1 ${first}`, `v1.2.2 ${second}`]);
    assert.equal(git(root, "rev-parse", "v1.2.1^{commit}"), first);
    assert.equal(git(root, "rev-parse", "v1.2.2^{commit}"), second);

    const stamped = readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
    assert.match(stamped, /## \[1\.2\.2\] - \d{4}-\d{2}-\d{2}\n\n### Changed\n\n- Bump `vite` from `7\.1\.2` to `7\.1\.4` \(#13\)\n\n## \[1\.2\.1\] - \d{4}-\d{2}-\d{2}\n\n### Added\n\n- X, for everyone\.\n\n## \[1\.2\.0\]/);
    assert.match(stamped, /## \[Unreleased\]\n\nNo unreleased changes\.\n/);
    assert.equal(existsSync(path.join(root, "changelog.d/feat-x.md")), false);
    assert.equal(readFileSync(path.join(root, ".git", "notes", "v1.2.1.md"), "utf8"), "### Added\n\n- X, for everyone.\n");

    const message = git(root, "log", "-1", "--format=%B");
    assert.match(message, /^chore\(release\): v1\.2\.1, v1\.2\.2 \[skip ci\]/);
    assert.equal(message.trimEnd().split("\n").at(-1), TRAILER);
    assert.equal(git(root, "status", "--porcelain"), "");

    printed.length = 0;
    assert.equal(main([], root), 0);
    assert.deepEqual(printed, []);
  });
});

test("walks past the stamp commit to the next untagged merge, and follows a new line", () => {
  withRepository((root, printed) => {
    repository(root);
    mergePullRequest(root, 12, "feat/x", "Add x", { "changelog.d/feat-x.md": "### Added\n\n- X.\n" });
    main([], root);
    const minor = mergePullRequest(root, 14, "feat/y", "Add y", {
      VERSION: "1.3.0\n",
      "changelog.d/feat-y.md": "### Added\n\n- Y.\n",
    });
    printed.length = 0;
    assert.equal(main([], root), 0);
    assert.deepEqual(printed, [`v1.3.0 ${minor}`]);
  });
});

test("a run whose merges added no fragment deletes nothing", () => {
  withRepository((root, printed) => {
    repository(root);
    write(root, "changelog.d/README.md", "Fragments.\n");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "docs: explain fragments");
    git(root, "tag", "-a", "v1.2.1", "-m", "Release v1.2.1");
    const bump = mergePullRequest(root, 13, "dependabot/npm/vite", "Bump vite", { "a.txt": "a\n" });
    assert.equal(main([], root), 0);
    assert.deepEqual(printed, [`v1.2.2 ${bump}`]);
    assert.deepEqual(git(root, "show", "--name-status", "--format=", "HEAD").split("\n"), [
      "M\tCHANGELOG.md",
    ]);
    assert.equal(existsSync(path.join(root, "changelog.d/README.md")), true);
    assert.equal(existsSync(path.join(root, "VERSION")), true);
  });
});

test("a dry run prints the plan and changes nothing", () => {
  withRepository((root, printed) => {
    repository(root);
    const head = mergePullRequest(root, 12, "feat/x", "Add x", { "changelog.d/feat-x.md": "### Fixed\n\n- X.\n" });
    assert.equal(main(["--dry-run"], root), 0);
    assert.equal(printed[0], `v1.2.1 ${head}`);
    assert.match(printed[1], /## \[1\.2\.1\] - [\d-]+\n\n### Fixed\n\n- X\./);
    assert.equal(git(root, "rev-parse", "HEAD"), head);
    assert.equal(git(root, "tag", "--list", "v1.2.1"), "");
  });
});

test("releases a malformed fragment's lines, and refuses a history with no release tag", () => {
  withRepository((root) => {
    repository(root);
    mergePullRequest(root, 12, "feat/x", "Add x", { "changelog.d/feat-x.md": "## [1.2.1]\n\n- X.\n" });
    assert.equal(main(["--dry-run"], root), 0);
    git(root, "tag", "-d", "v1.2.0");
    assert.throws(() => main([], root), /No three-part tag/);
  });
});

test("fragment names are literal, unquoted paths, and a re-added name counts as added", () => {
  withRepository((root, printed) => {
    repository(root);
    write(root, "changelog.d/README.md", "Fragments.\n");
    write(root, "changelog.d/fix-a.md", "### Fixed\n\n- A leftover.\n");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "chore: leftovers");
    git(root, "tag", "-a", "v1.2.1", "-m", "Release v1.2.1");
    mergePullRequest(root, 12, "fix/ab", "Fix a and b", {
      "changelog.d/fix-[ab].md": "### Fixed\n\n- A and b.\n",
      "changelog.d/café.md": "### Added\n\n- Café.\n",
    });
    // A merge that deletes the leftover and adds the same text under a new name: no rename.
    git(root, "switch", "-q", "-c", "chore/rename");
    git(root, "mv", "changelog.d/fix-a.md", "changelog.d/fix-a-again.md");
    git(root, "commit", "-q", "-m", "Rename");
    git(root, "switch", "-q", "main");
    git(root, "merge", "-q", "--no-ff", "chore/rename", "-m", "Merge pull request #13 from o/chore/rename");

    assert.equal(main([], root), 0);
    assert.equal(printed.length, 2);
    const stamped = readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
    assert.match(stamped, /## \[1\.2\.3\][^]*- A leftover\.[^]*## \[1\.2\.2\][^]*- Café\.[^]*- A and b\./);
    const removed = git(root, "show", "--name-status", "--format=", "HEAD").split("\n").sort();
    assert.deepEqual(removed, [
      "D\tchangelog.d/café.md",
      "D\tchangelog.d/fix-[ab].md",
      "D\tchangelog.d/fix-a-again.md",
      "M\tCHANGELOG.md",
    ]);
    assert.equal(existsSync(path.join(root, "changelog.d/README.md")), true);
  });
});
