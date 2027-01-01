import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  classifyEdit,
  classifyGh,
  classifyGit,
  decide,
  defaultContext,
  deliveryRun,
  emptySettings,
  evaluate,
  parseGuardSettings,
  parsePayload,
  render,
  repoRoot,
  resolveDirs,
  splitCommands,
  windowsWarnings,
} from "./guard.mjs";

// Node's own `import.meta.dirname`; a runner that leaves it unset (Vitest gives `import.meta.url` a
// non-file scheme) runs from the repository root, where the scripts are in `scripts/`.
const guardPath = path.join(import.meta.dirname ?? path.resolve("scripts"), "guard.mjs");

// Every side effect the guard has, faked: files and folders by path, and git answers by
// subcommand (`status` gives porcelain output, `rev-parse` the branch; missing means git failed), or
// by directory first where a test has several repositories (`gitIn`).
function fakeCtx({ platform = "linux", root = "/repo", files = {}, dirs = [], git = {}, gitIn = {} } = {}) {
  const key = (p) => (platform === "win32" ? p.toLowerCase() : p);
  const fileMap = new Map(Object.entries(files).map(([p, content]) => [key(p), content]));
  const dirSet = new Set(dirs.map(key));
  const calls = [];
  return {
    platform,
    home: platform === "win32" ? "C:/Users/me" : "/home/me",
    root,
    cwd: root,
    calls,
    exists: (p) => fileMap.has(key(p)) || dirSet.has(key(p)),
    missing: (p) => !fileMap.has(key(p)) && !dirSet.has(key(p)),
    readFile: (p) => fileMap.get(key(p)) ?? null,
    git: (dir, args) => {
      calls.push(`${dir}: git ${args.join(" ")}`);
      return (gitIn[dir] ?? git)[args[0]] ?? null;
    },
  };
}

const repo = (extra = {}) => ({ dirs: ["/repo/.git", ...(extra.dirs ?? [])], ...extra, files: { "/repo/scripts/sync-agents.mjs": "", ...extra.files } });
const CLEAN = { status: "", "rev-parse": "feat/x\n" };
const ORIGIN = "origin\thttps://github.com/me/project.git (fetch)\norigin\thttps://github.com/me/project.git (push)\n";
const DIRTY = { status: " M src/a.js\n?? notes.txt\n", "rev-parse": "feat/x\n", remote: ORIGIN };

function bash(command, options = {}) {
  const ctx = fakeCtx(repo(options));
  return evaluate({ tool: options.tool ?? "Bash", input: { command }, cwd: options.cwd ?? "/repo", session: options.session ?? null }, ctx);
}

const rules = (result) => [...(result?.reason ?? "").matchAll(/\[guard (\w+)\]/g)].map((m) => m[1]);
const outcome = (result) => (result ? (result.decision ?? "warn") : null);

// PreToolUse calls from Codex CLI 0.180.0 (#262), with ids, user name and folders replaced.
// Keep them here so consumers get them with the test. Linux used a stand-in model in a container.
const codexCalls = {
  windows: {
    shell: {
      session_id: "session-1",
      turn_id: "turn-1",
      transcript_path: "C:\\Users\\me\\.codex\\sessions\\rollout.jsonl",
      cwd: "C:\\dev\\project",
      hook_event_name: "PreToolUse",
      model: "gpt-6.3-astra",
      permission_mode: "default",
      tool_name: "Bash",
      tool_input: {
        command: "gh pr merge 20 --merge"
      },
      tool_use_id: "call-1"
    },
    subagentShell: {
      session_id: "session-1",
      turn_id: "turn-1",
      agent_id: "agent-1",
      agent_type: "default",
      transcript_path: "C:\\Users\\me\\.codex\\sessions\\rollout-agent-1.jsonl",
      cwd: "C:\\dev\\project",
      hook_event_name: "PreToolUse",
      model: "gpt-6.3-astra",
      permission_mode: "default",
      tool_name: "Bash",
      tool_input: {
        command: "echo probe-deny"
      },
      tool_use_id: "call-1"
    },
    edit: {
      session_id: "session-1",
      turn_id: "turn-1",
      agent_id: "agent-1",
      agent_type: "default",
      transcript_path: "C:\\Users\\me\\.codex\\sessions\\rollout-agent-1.jsonl",
      cwd: "C:\\dev\\project",
      hook_event_name: "PreToolUse",
      model: "gpt-6.3-astra",
      permission_mode: "default",
      tool_name: "apply_patch",
      tool_input: {
        command: "*** Begin Patch\n*** Update File: test/kebabCase.test.mjs\n@@\n test(\"joins lower-case words with hyphens\", () => {\n   assert.equal(kebabCase(\"Hello World\"), \"hello-world\");\n });\n+\n+test(\"gives an empty string when there are no words\", () => {\n+  assert.equal(kebabCase(\"\"), \"\");\n+  assert.equal(kebabCase(\" \\t\\n\"), \"\");\n+});\n*** End Patch"
      },
      tool_use_id: "call-1",
      tool_target_is_remote: false
    },
    editSeveralFiles: {
      session_id: "session-1",
      turn_id: "turn-1",
      agent_id: "agent-1",
      agent_type: "default",
      transcript_path: "C:\\Users\\me\\.codex\\sessions\\rollout-agent-1.jsonl",
      cwd: "C:\\dev\\project",
      hook_event_name: "PreToolUse",
      model: "gpt-6.3-astra",
      permission_mode: "default",
      tool_name: "apply_patch",
      tool_input: {
        command: "*** Begin Patch\n*** Update File: src/reverseWords.mjs\n@@\n-  return text.match(/\\S+/g).reverse().join(\" \");\n+  return (text.match(/\\S+/g) ?? []).reverse().join(\" \");\n*** Update File: README.md\n@@\n - `swapCase(text)` in `src/swapCase.mjs` swaps upper and lower case.\n+- `reverseWords(text)` in `src/reverseWords.mjs` joins whitespace-separated words in reverse order with one space.\n*** End Patch"
      },
      tool_use_id: "call-1",
      tool_target_is_remote: false
    }
  },
  linux: {
    shell: {
      session_id: "session-1",
      turn_id: "turn-1",
      transcript_path: "/home/me/.codex/sessions/rollout.jsonl",
      cwd: "/work/project",
      hook_event_name: "PreToolUse",
      model: "gpt-6.3-astra",
      permission_mode: "default",
      tool_name: "Bash",
      tool_input: {
        command: "echo hello"
      },
      tool_use_id: "call-1"
    },
    edit: {
      session_id: "session-1",
      turn_id: "turn-1",
      transcript_path: "/home/me/.codex/sessions/rollout.jsonl",
      cwd: "/work/project",
      hook_event_name: "PreToolUse",
      model: "gpt-6.3-astra",
      permission_mode: "default",
      tool_name: "apply_patch",
      tool_input: {
        command: "*** Begin Patch\n*** Add File: captured.txt\n+hello\n*** End Patch\n"
      },
      tool_use_id: "call-1",
      tool_target_is_remote: false
    }
  }
};

function codexCall(call, ctx, command = call.tool_input.command) {
  const payload = parsePayload(JSON.stringify({ ...call, tool_input: { command } }));
  return evaluate(payload, ctx, { codex: true });
}

test("Codex Bash uses PowerShell on Windows and Bash on Linux, including subagent calls", () => {
  const win = fakeCtx({ platform: "win32", root: "C:/dev/project" });
  const { shell, subagentShell } = codexCalls.windows;
  assert.equal(codexCall(shell, win), null);
  assert.equal(outcome(codexCall(shell, win, "& 'git.exe' push --f`orce")), "deny");
  assert.equal(outcome(codexCall(subagentShell, win, "& gh pr merge 20 --ad`min")), "deny");
  const linux = fakeCtx({ root: "/work/project" });
  assert.equal(codexCall(codexCalls.linux.shell, linux), null);
  assert.equal(outcome(codexCall(codexCalls.linux.shell, linux, "git push --fo\\rce")), "deny");
  assert.equal(outcome(bash("git push --fo\\rce", { platform: "win32", cwd: "C:/dev/project" })), "deny");
  withRepo((cwd) => {
    const command = process.platform === "win32" ? "& 'git.exe' push --f`orce" : "git push --fo\\rce";
    const input = JSON.stringify({ ...shell, cwd, tool_input: { command } });
    const result = runGuard(cwd, input, ["--codex"]);
    assert.equal(result.status, 0);
    assert.equal(hookOutput(result)?.permissionDecision, "deny");
  });
});

test("Codex patches check every path including both ends of a rename", () => {
  const { edit, editSeveralFiles } = codexCalls.windows;
  const root = "C:/dev/project";
  const win = fakeCtx({
    root, platform: "win32", dirs: [`${root}/.git`],
    files: {
      [`${root}/scripts/sync-agents.mjs`]: "",
      [`${root}/skills-lock.json`]: JSON.stringify({ skills: { ship: { source: "." } } }),
    },
  });
  const patch = (command) => codexCall(editSeveralFiles, win, command);
  assert.equal(codexCall(edit, win), null);
  assert.equal(patch(), null);
  const several = editSeveralFiles.tool_input.command;
  const renamed = several.replace("README.md", "README.md\n*** Move to: .codex/agents/new agent.toml");
  assert.deepEqual(rules(patch(renamed)), ["D2"]);
  assert.deepEqual(rules(patch(several.replace("README.md", ".claude/skills/demo/SKILL.md"))), ["D1"]);
  const mixed = [
    "*** Begin Patch",
    "*** Update File: .agents/skills/ship/SKILL.md",
    "*** Move to: local.md",
    "*** Delete File: .Claude\\skills\\demo\\SKILL.md",
    "*** Add File: .codex/agents/b.toml",
    "+hello",
    "*** End Patch",
  ].join("\r\n");
  assert.deepEqual(rules(patch(mixed)), ["D3", "D1", "D2"]);
  const linux = fakeCtx({ root: "/work/project", dirs: ["/work/project/.git"], files: { "/work/project/scripts/sync-agents.mjs": "" } });
  const add = codexCalls.linux.edit;
  assert.equal(codexCall(add, linux), null);
  assert.equal(outcome(codexCall(add, linux, add.tool_input.command.replace("captured.txt", ".codex/agents/demo.toml"))), "deny");
  assert.equal(patch(add.tool_input.command.replace("+hello", "+*** Delete File: .codex/agents/example.toml")), null);
});

test("Codex keeps a mirror denial when another path has an unreadable lock", () => {
  const root = "/work/project";
  const ctx = fakeCtx({
    root, dirs: [`${root}/.git`],
    files: { [`${root}/scripts/sync-agents.mjs`]: "", [`${root}/skills-lock.json`]: "{" },
  });
  const installed = "*** Delete File: .agents/skills/demo/SKILL.md";
  const mirror = "*** Delete File: .claude/skills/demo/SKILL.md";
  const patch = (...files) => codexCall(codexCalls.linux.edit, ctx, ["*** Begin Patch", ...files, "*** End Patch"].join("\n"));
  assert.deepEqual(rules(patch(installed, mirror)), ["D1"]);
  assert.deepEqual(rules(patch(mirror, installed)), ["D1"]);
  assert.equal(outcome(patch(installed)), "ask");
});

// --- Tokenizer -----------------------------------------------------------------------------------

test("the tokenizer splits on separators and newlines, and respects quotes", () => {
  const words = (text, shell) => splitCommands(text, shell).map((c) => c.words.join(" "));
  const cases = [
    ["git status; git log && npm test || echo no", ["git status", "git log", "npm test", "echo no"]],
    ["a | b & c\nd", ["a", "b", "c", "d"]],
    [`echo "a; b && c" 'd | e'`, ["echo a; b && c d | e"]],
    [`git commit -m "it's \\"quoted\\""`, [`git commit -m it's "quoted"`]],
    ["FOO=1 BAR=2 env -u X sudo -u me git push", ["git push"]],
    ["git status 2>&1 >/dev/null | tee out.log", ["git status", "tee out.log"]],
    ["git log >out.txt 2>err.txt; echo x &>/dev/null", ["git log", "echo x"]],
    ["ls # git reset --hard", ["ls"]],
    ["if true; then git reset --hard; fi", ["true", "git reset --hard", "fi"]],
  ];
  for (const [text, expected] of cases) assert.deepEqual(words(text), expected, text);
});

test("heredoc bodies are skipped unless a shell reads them", () => {
  const programs = (text) => splitCommands(text).map((c) => c.words.join(" "));
  assert.deepEqual(programs("cat <<'EOF' > f.txt\ngit reset --hard\nEOF\necho done"), ["cat", "echo done"]);
  assert.deepEqual(programs("cat <<-EOF\n\tgit push -f\n\tEOF\n"), ["cat"]);
  assert.deepEqual(programs("bash <<EOF\ngit push -f\nEOF\n"), ["bash", "git push -f"]);
  assert.deepEqual(programs("sh -s <<< 'git branch -D x'"), ["sh -s", "git branch -D x"]);
  const [cat] = splitCommands("cat <<EOF\na\nb\nEOF\n");
  assert.deepEqual([cat.heredocs[0].lines, cat.heredocs[0].body], [2, "a\nb"]);
});

test("bash -c, eval, substitutions and pwsh -Command are checked as commands too", () => {
  const programs = (text, shell) => splitCommands(text, shell).map((c) => c.words.join(" "));
  assert.ok(programs("bash -lc 'git push --force'").includes("git push --force"));
  assert.ok(programs("eval git branch -D old").includes("git branch -D old"));
  assert.ok(programs('echo "$(git reset --hard)"').includes("git reset --hard"));
  assert.ok(programs("echo `git clean -fdx`").includes("git clean -fdx"));
  assert.ok(programs(`powershell.exe -NoProfile -Command "git reset --hard"`).includes("git reset --hard"));
  const encoded = Buffer.from("git push -f", "utf16le").toString("base64");
  assert.ok(programs(`pwsh -EncodedCommand ${encoded}`).includes("git push -f"));
});

test("PowerShell: quotes, the call operator, backtick escapes and redirection", () => {
  const programs = (text) => splitCommands(text, "powershell").map((c) => c.words.join(" "));
  assert.deepEqual(programs("cd C:\\dev\\x; git status 2>&1 | Out-Null"), ["cd C:\\dev\\x", "git status", "Out-Null"]);
  assert.deepEqual(programs("git commit -m 'it''s' -m \"say `\"hi`\"\""), [`git commit -m it's -m say "hi"`]);
  assert.ok(programs("& 'C:/Program Files/Git/bin/bash.exe' -lc 'git push origin +main'").includes("git push origin +main"));
  assert.deepEqual(programs("Get-ChildItem | ForEach-Object { git checkout -- $_ }").at(-1), "git checkout -- $_");
});

test("text that cannot be parsed asks only when it mentions something risky", () => {
  assert.throws(() => splitCommands('echo "open'), /unterminated double quote/);
  assert.throws(() => splitCommands("cat <<EOF\nno end"), /heredoc without its closing EOF/);
  assert.equal(bash('echo "open'), null);
  const result = bash("git push --force 'open");
  assert.equal(result.decision, "ask");
  assert.match(result.reason, /Could not parse/);
});

// --- Directories ---------------------------------------------------------------------------------

test("cd and git -C move the directory a git command acts in; a subshell's cd ends with it", () => {
  const dirs = (text, cwd = "/repo", shell = "bash") =>
    resolveDirs(splitCommands(text, shell), cwd, { platform: "linux", home: "/home/me" });
  assert.deepEqual(dirs("cd sub && git status"), ["/repo/sub", "/repo/sub"]);
  assert.deepEqual(dirs("git -C ../other -C x status"), ["/other/x"]);
  assert.deepEqual(dirs("(cd a && git status); git status"), ["/repo/a", "/repo/a", "/repo"]);
  assert.deepEqual(dirs("cd $X; git status"), [null, null]);
  assert.deepEqual(dirs("cd -; git status"), [null, null]);
  assert.deepEqual(dirs("cd; git status"), ["/home/me", "/home/me"]);
  assert.deepEqual(dirs("cd /abs; git status", null), ["/abs", "/abs"]);
  // Unquoted, bash eats the backslash (`..\y` is `..y`), so a Windows path is quoted.
  const win = resolveDirs(splitCommands("cd /c/dev/x && git -C '..\\y' status"), "C:\\dev\\skills", { platform: "win32" });
  assert.deepEqual(win, ["C:/dev/x", "C:/dev/y"]);
  const ps = resolveDirs(splitCommands("Set-Location -Path sub; git status", "powershell"), "C:\\dev\\skills", { platform: "win32" });
  assert.deepEqual(ps, ["C:/dev/skills/sub", "C:/dev/skills/sub"]);
});

test("the repository root is the nearest folder holding .git, folder or worktree file", () => {
  const ctx = fakeCtx({ files: { "/wt/feature/.git": "gitdir: /repo/.git/worktrees/feature" }, dirs: ["/repo/.git"] });
  assert.equal(repoRoot("/repo/a/b", ctx), "/repo");
  assert.equal(repoRoot("/wt/feature/src", ctx), "/wt/feature");
  assert.equal(repoRoot("/elsewhere", ctx), null);
  const win = fakeCtx({ platform: "win32", dirs: ["C:/dev/skills/.git"] });
  assert.equal(repoRoot("c:/Dev/Skills/x", win).toLowerCase(), "c:/dev/skills");
});

// --- Push and merge ------------------------------------------------------------------------------

test("push: force denies, main and deletes ask, a feature branch passes", () => {
  const cases = [
    ["git push --force", "feat/x", ["D5"]],
    ["git push -f origin feat/x", "feat/x", ["D5"]],
    ["git push -uf origin feat/x", "feat/x", ["D5"]],
    ["git push --force-with-lease=feat/x origin feat/x", "feat/x", ["D5"]],
    ["git push --mirror", "feat/x", ["D5", "A1"]],
    ["git push origin +feat/x", "feat/x", ["D5"]],
    ["git push origin main", "feat/x", ["A1"]],
    ["git push origin HEAD:refs/heads/master", "feat/x", ["A1"]],
    ["git push --all origin", "feat/x", ["A1"]],
    ["git push", "main", ["A1"]],
    ["git push origin HEAD", "main", ["A1"]],
    ["git push --delete origin old", "feat/x", ["A2"]],
    ["git push origin -d old", "feat/x", ["A2"]],
    ["git push origin :old", "feat/x", ["A2"]],
    ["git push -u origin feat/x", "main", []],
    ["git push", "feat/x", []],
    ["git push origin --tags", "main", []],
    ["git push --no-force-with-lease origin feat/x", "feat/x", []],
  ];
  for (const [command, branch, expected] of cases) {
    const found = classifyGit(command.split(" ").slice(1), { dir: "/repo", branch: () => branch, destination: () => "project" });
    assert.deepEqual(found.map((f) => f.rule), expected, command);
  }
  const unknown = classifyGit(["push"], { dir: null, branch: () => null });
  assert.deepEqual(unknown.map((f) => [f.level, f.rule]), [["ask", "A5"]]);
});

// `git remote -v` for remotes given as `{ name: address }`, or `{ name: [fetch, push] }`.
const remotes = (addresses) =>
  Object.entries(addresses)
    .map(([name, urls]) => [name, ...[urls, urls].flat()])
    .map(([name, fetch, push]) => `${name}\t${fetch} (fetch)\n${name}\t${push} (push)\n`)
    .join("");

const PROJECT = "https://github.com/me/project.git";
const CONFIG = "core.repositoryformatversion 0\n";
// The project the guard sits in, and beside it a wiki, a companion, another clone and a stranger.
const REPOSITORIES = {
  "/repo": { "rev-parse": "main\n", config: CONFIG, remote: remotes({ origin: PROJECT, wiki: "https://github.com/me/project.wiki.git" }) },
  "/wiki": { "rev-parse": "master\n", config: CONFIG, remote: remotes({ origin: "https://github.com/me/project.wiki.git" }) },
  "/repo/private": { "rev-parse": "main\n", config: CONFIG, remote: remotes({ origin: "git@github.com:me/project-notes.git" }) },
  "/clone": { "rev-parse": "main\n", config: CONFIG, remote: remotes({ origin: "git@github.com:Me/Project" }) },
  "/unread": { "rev-parse": "main\n" },
};
const pushFrom = (cwd, command, gitIn = REPOSITORIES) => bash(command, { cwd, gitIn });

test("a push to main asks only when it lands on the project the guard sits in", () => {
  for (const command of ["git push", "git push origin main", "git push origin HEAD", "git push --all", "git push origin HEAD:refs/heads/master"]) {
    assert.deepEqual(rules(pushFrom("/repo", command)), ["A1"], `project: ${command}`);
    assert.deepEqual(rules(pushFrom("/clone", command)), ["A1"], `second clone: ${command}`);
    assert.equal(pushFrom("/wiki", command), null, `wiki: ${command}`);
    assert.equal(pushFrom("/repo/private", command), null, `companion: ${command}`);
    assert.deepEqual(rules(pushFrom("/unread", command)), ["A5"], `unreadable: ${command}`);
  }
  assert.equal(pushFrom("/repo", "git -C private push origin main"), null);
  assert.deepEqual(rules(pushFrom("/wiki", "git -C ../repo push origin main")), ["A1"]);
  assert.equal(pushFrom("/repo", "git push wiki master"), null);
});

test("a push to main asks when the project's own remote is missing, or fetches and pushes elsewhere", () => {
  const project = (remote) => ({ ...REPOSITORIES, "/repo": { ...REPOSITORIES["/repo"], remote } });
  assert.deepEqual(rules(pushFrom("/clone", "git push origin main", project(""))), ["A5"]);
  // A fork that pushes elsewhere than it fetches from: both are the project's.
  const split = project(remotes({ origin: [PROJECT, "https://github.com/me/fork.git"] }));
  assert.deepEqual(rules(pushFrom("/clone", "git push origin main", split)), ["A1"]);
  assert.deepEqual(rules(pushFrom("/wiki", "git push https://github.com/me/fork.git main", split)), ["A1"]);
  assert.equal(pushFrom("/wiki", "git push origin main", split), null);
});

test("the project is the same however its address is written, and a wiki or a namesake is not", () => {
  // An address shaped like a mailbox must be at `github.com` or a reserved name: a consumer's
  // contact-data check rejects any other (`docs/consumer-traps.md`).
  const same = [
    "https://github.com/me/project",
    "https://github.com/me/project.git/",
    "https://token@github.com/ME/Project.git",
    "http://www.github.com/me/project",
    "git@github.com:me/project.git",
    "github.com:/me/project.git",
    "ssh://git@github.com/me/project.git",
    "ssh://ssh.github.com:443/me/project.git",
    "git+ssh://git@github.com:22/me/project",
  ];
  const other = [
    "https://github.com/me/project.wiki.git",
    "git@github.com:me/project.wiki.git",
    "https://github.com/me/project-notes",
    "https://github.com/you/project.git",
    "https://gitlab.com/me/project.git",
    "https://github.com/me/project/sub",
  ];
  // An SSH alias, a local path and an address no one can compare: any of them could be the project.
  const unreadable = ["github-work:me/project.git", "../elsewhere", "/srv/git/project.git", ".", "file:///srv/project.git", "C:/dev/project", "nowhere", "https://github.com/project", "https://github.com/me/%70roject", "$REMOTE", "\"$(cat remote.txt)\""];
  // A second GitHub account's usual alias has a dot, so it reads like a host of its own.
  unreadable.push("git@github.com-work:me/project.git", "ssh://git@github.com-work/me/project");
  other.push("git@github.com-work:me/project-notes.git", "git@gitlab.example.com:you/project.git");
  for (const url of same) assert.deepEqual(rules(pushFrom("/repo", `git push ${url} main`)), ["A1"], url);
  for (const url of other) assert.equal(pushFrom("/repo", `git push ${url} main`), null, url);
  for (const url of unreadable) assert.deepEqual(rules(pushFrom("/repo", `git push ${url} main`)), ["A5"], url);
  // As the remote's own address, not only as a word in the command.
  for (const url of same) {
    assert.deepEqual(rules(pushFrom("/clone", "git push", { ...REPOSITORIES, "/clone": { ...REPOSITORIES["/clone"], remote: remotes({ origin: url }) } })), ["A1"], url);
  }
});

test("a push without a remote goes where git would send it, and a push address beats a fetch one", () => {
  // Every repository has the format version, so an answer without it is a git that failed.
  const at = (config, addresses) => ({
    ...REPOSITORIES,
    "/other": { "rev-parse": "main\n", config: `core.repositoryformatversion 0\n${config}`, remote: remotes(addresses) },
  });
  const notes = "https://github.com/me/notes.git";
  const both = { origin: PROJECT, notes };
  const cases = [
    ["", both, ["A1"]],
    ["branch.main.remote notes\n", both, []],
    ["branch.main.remote origin\nbranch.main.pushremote notes\n", both, []],
    ["branch.main.remote notes\nremote.pushdefault origin\n", both, ["A1"]],
    ["branch.main.remote notes\nbranch.main.pushremote origin\n", both, ["A1"]],
    ["branch.feat/x.remote notes\n", both, ["A1"]],
    [`branch.main.remote ${PROJECT}\n`, both, ["A1"]],
    ["", { notes }, []],
    ["", { upstream: PROJECT }, ["A1"]],
    ["", { a: notes, b: PROJECT }, ["A5"]],
    ["", { origin: [PROJECT, notes] }, []],
    ["", { origin: [notes, PROJECT] }, ["A1"]],
  ];
  for (const [config, addresses, expected] of cases) {
    assert.deepEqual(rules(pushFrom("/other", "git push", at(config, addresses))), expected, JSON.stringify([config, addresses]));
  }
  // Every push address of a remote receives the push, so one that is the project's is enough.
  const twice = { ...REPOSITORIES, "/other": { "rev-parse": "main\n", config: CONFIG, remote: `origin\t${notes} (fetch)\norigin\t${notes} (push)\norigin\t${PROJECT} (push)\n` } };
  assert.deepEqual(rules(pushFrom("/other", "git push origin main", twice)), ["A1"]);
  // A config git could not read says nothing about the default remote.
  const failed = { ...REPOSITORIES, "/other": { "rev-parse": "main\n", remote: remotes({ origin: notes }) } };
  assert.deepEqual(rules(pushFrom("/other", "git push", failed)), ["A5"]);
  // `--repo` names the destination when no argument does.
  assert.equal(pushFrom("/repo", "git push --repo wiki --all"), null);
  assert.equal(pushFrom("/repo", "git push --repo=wiki --all"), null);
  assert.deepEqual(rules(pushFrom("/repo", "git push --repo=wiki origin main")), ["A1"]);
});

test("a destination the same command changes, or a config option could, is unreadable", () => {
  for (const command of [
    `git remote set-url origin ${PROJECT} && git push origin main`,
    "git config remote.origin.url x && git push origin main",
    "git config branch.main.remote x && git push origin main",
    "git config --global url.x.insteadOf y && git push origin main",
    `git remote add up ${PROJECT} && git push origin main`,
    "git remote rename origin old && git push origin main",
    "git remote remove origin && git push origin main",
    "git remote rm origin && git push origin main",
    "GIT_NAMESPACE=x git push origin main",
    "GIT_WORK_TREE=/repo git push origin main",
    "GIT_COMMON_DIR=/repo/.git git push origin main",
    "GIT_CONFIG_COUNT=1 git push origin main",
    "git --namespace=x push origin main",
    `git -c remote.origin.url=${PROJECT} push origin main`,
    "git -c url.x.insteadOf=y push origin main",
    "git --config-env=remote.origin.url=ADDRESS push origin main",
    "GIT_DIR=/repo/.git git push origin main",
    "git --git-dir=/repo/.git push origin main",
  ]) {
    assert.deepEqual(rules(pushFrom("/wiki", command)), ["A5"], command);
  }
  for (const command of ["git remote -v && git push origin main", "git config user.name && git push origin main", "git -c user.name=x push origin main"]) {
    assert.equal(pushFrom("/wiki", command), null, command);
  }
  // The project's own address must be readable too, or nothing can be called different.
  assert.deepEqual(rules(pushFrom("/wiki", "git push", { "/wiki": REPOSITORIES["/wiki"] })), ["A5"]);
  for (const origin of ["github-work:me/project.git", "git@github.com-work:me/project.git"]) {
    const alias = { ...REPOSITORIES, "/repo": { ...REPOSITORIES["/repo"], remote: remotes({ origin }) } };
    assert.deepEqual(rules(pushFrom("/clone", "git push origin main", alias)), ["A5"], origin);
  }
  // Without an `origin`, any of its remotes could be the project.
  const forked = { ...REPOSITORIES, "/repo": { ...REPOSITORIES["/repo"], remote: remotes({ a: "https://github.com/you/fork", b: PROJECT }) } };
  assert.deepEqual(rules(pushFrom("/clone", "git push origin main", forked)), ["A1"]);
  // A branch that cannot be read matters only where `main` is the project's.
  const detached = { ...REPOSITORIES, "/wiki": { ...REPOSITORIES["/wiki"], "rev-parse": null } };
  assert.equal(pushFrom("/wiki", "git push origin HEAD", detached), null);
  assert.deepEqual(rules(pushFrom("/clone", "git push origin HEAD", { ...REPOSITORIES, "/clone": { ...REPOSITORIES["/clone"], "rev-parse": null } })), ["A5"]);
});

test("a force-push and a remote delete are judged as before, whatever the destination", () => {
  assert.equal(pushFrom("/wiki", "git push --force origin master").decision, "deny");
  assert.deepEqual(rules(pushFrom("/wiki", "git push --force origin master")), ["D5"]);
  assert.deepEqual(rules(pushFrom("/wiki", "git push origin --delete master")), ["A2"]);
  assert.deepEqual(rules(pushFrom("/repo", "git push --mirror")), ["D5"]);
  // A feature branch passes without asking where it goes.
  const ctx = fakeCtx(repo({ gitIn: REPOSITORIES }));
  assert.equal(evaluate({ tool: "Bash", input: { command: "git push -u origin feat/x" }, cwd: "/repo" }, ctx), null);
  assert.deepEqual(ctx.calls, []);
});

test("gh pr merge with --admin, --squash, --rebase or --auto is denied", () => {
  const cases = [
    ["pr merge 12 --admin", true],
    ["pr merge 12 --squash", true],
    ["pr merge 12 -s", true],
    ["pr merge 12 -r --delete-branch", true],
    ["pr merge --auto --merge 12", true],
    ["-R o/r pr merge 12 --merge", false],
    ["pr merge 12 --merge -b squash", false],
    ["pr view 12 --squash", false],
  ];
  for (const [args, denied] of cases) {
    assert.equal(classifyGh(args.split(" ")).some((f) => f.rule === "D6"), denied, args);
  }
});

// --- Dirty-gated commands ------------------------------------------------------------------------

test("each discarding command asks when the tree is dirty and passes when it is clean", () => {
  const gated = [
    "git checkout -- src/a.js",
    "git checkout .",
    "git checkout -f main",
    "git checkout main src/a.js",
    "git checkout src",
    "git restore src/a.js",
    "git restore --staged --worktree src/a.js",
    "git reset --hard",
    "git reset --hard HEAD~1",
    "git switch --discard-changes main",
  ];
  for (const command of gated) {
    assert.deepEqual(rules(bash(command, { git: DIRTY, dirs: ["/repo/src"] })), ["A4"], `dirty: ${command}`);
    assert.equal(bash(command, { git: CLEAN, dirs: ["/repo/src"] }), null, `clean: ${command}`);
  }
});

test("switching branches, unstaging and a soft reset pass on a dirty tree without a git call", () => {
  for (const command of ["git checkout main", "git checkout -b feat/y origin/main", "git restore --staged src/a.js", "git restore -S x", "git reset HEAD~1", "git status"]) {
    const ctx = fakeCtx(repo({ git: DIRTY }));
    assert.equal(evaluate({ tool: "Bash", input: { command }, cwd: "/repo" }, ctx), null, command);
    if (!command.startsWith("git checkout")) assert.deepEqual(ctx.calls, [], command);
  }
});

test("git clean: -x always asks; otherwise only untracked files gate it", () => {
  assert.deepEqual(rules(bash("git clean -fdx", { git: CLEAN })), ["A4c"]);
  assert.deepEqual(rules(bash("git clean -X -f", { git: CLEAN })), ["A4c"]);
  assert.equal(bash("git clean -ndx", { git: CLEAN }), null);
  assert.deepEqual(rules(bash("git clean -fd", { git: DIRTY })), ["A4"]);
  assert.equal(bash("git clean -fd", { git: { status: " M a.js\n" } }), null);
});

test("a git state it cannot read asks (A5), and the dirty check runs where cd and -C point", () => {
  assert.deepEqual(rules(bash("git reset --hard", { git: {} })), ["A5"]);
  assert.deepEqual(rules(bash("cd $SOMEWHERE && git reset --hard", { git: CLEAN })), ["A5"]);
  const ctx = fakeCtx(repo({ git: CLEAN }));
  evaluate({ tool: "Bash", input: { command: "cd sub && git -C private reset --hard" }, cwd: "/repo" }, ctx);
  assert.deepEqual(ctx.calls, ["/repo/sub/private: git status --porcelain --untracked-files=normal"]);
});

test("256 xargs and find apply the command rules to each invocation", () => {
  for (const command of [
    "xargs git push -f",
    "echo x | xargs -0rn 1 -P 4 -- git push --force origin",
    "xargs -a list --delimiter , --max-args=2 env git push -f",
    "xargs -I{} git push origin +{}",
    "find -exec git push -f \\;",
    "find . -execdir git push --force {} +",
    "find . -ok git push -f {} \\;",
    "find . -okdir git push -f {} \\;",
    "find . -exec echo {} \\; -exec git push -f {} \\;",
    "find . -name '-exec' -exec git push -f {} \\;",
    "xargs -n1 sh -c 'git push -f' sh",
    "xargs --max-procs 2 xargs -0 git push -f",
    "find . -exec sh -c 'git push -f' sh {} +",
  ]) {
    assert.deepEqual(rules(bash(command)), ["D5"], command);
  }
  assert.deepEqual(rules(bash("echo 1 | xargs gh pr merge --squash")), ["D6"]);
  assert.deepEqual(rules(bash("xargs -n 1 git push -f 'open")), ["A5"]);
  assert.deepEqual(rules(bash("find . -exec gh pr merge --admin 'open")), ["A5"]);
  assert.deepEqual(rules(bash("find . -exec git status \\; -name x -exec gh pr merge --admin {} \\;")), ["D6"]);
  const files = { "/repo/docs/agents/guard.md": WRAPPERS_MD };
  assert.deepEqual(rules(bash("xargs cst git push -f", { files })), ["D5"]);
  assert.deepEqual(rules(bash("xargs git push origin topic", { files })), ["R"]);
  for (const command of [
    "xargs echo git push --force",
    "xargs -I X echo 'git push -f' X",
    "find . -name '-exec' -print",
    "find . -exec git status \\; -name --force",
    "find . -exec git push origin topic \\; -name --force",
    "find . -exec echo 'git push -f' {} +",
  ]) {
    assert.equal(bash(command, { git: CLEAN }), null, command);
  }
});

test("256 names from stdin and find and directories chosen by find are unknown", () => {
  const git = { ...CLEAN, ...BRANCHES };
  for (const command of [
    "git branch --merged | xargs git branch -D",
    "xargs git branch -D merged",
    "xargs -I merged git branch -D merged",
    "xargs --replace=merged git branch -D merged",
    "find . -exec git branch -D {} +",
    "xargs git push origin",
    "xargs -I BRANCH git push origin BRANCH",
    "find . -exec git push origin {} \\;",
    "find . -execdir git reset --hard \\;",
    "find . -okdir git reset --hard \\;",
  ]) {
    assert.deepEqual(rules(bash(command, { git })), ["A5"], command);
  }
  assert.equal(bash("xargs git branch -d", { git }), null);
  assert.equal(outcome(duringRun("xargs git branch -D", "runner")), "deny");
  assert.equal(outcome(duringRun("xargs git branch -D", "someone-else")), "ask");
  assert.equal(bash("xargs -IX git push origin topic", { git }), null);
  assert.equal(bash("xargs -I X git branch -D merged", { git }), null);
  assert.equal(bash("xargs --replace=xmerged git branch -D merged", { git }), null);
  assert.equal(bash("find . -exec git reset --hard \\;", { git }), null);
  assert.deepEqual(rules(bash("find . -exec git reset --hard \\;", { git: DIRTY })), ["A4"]);
});

test("indirect checkout checks unknown file names against a dirty worktree", () => {
  for (const command of ["xargs git checkout", "xargs -I X git checkout X", "find . -exec git checkout {} \\;"]) {
    assert.deepEqual(rules(bash(command, { git: DIRTY })), ["A4"], command);
    assert.equal(bash(command, { git: CLEAN }), null);
  }
  assert.equal(bash("find . -exec git checkout topic \\;", { git: DIRTY }), null);
  assert.equal(bash("xargs -I X git -c user.name=X checkout topic", { git: DIRTY }), null);
});

// Existing behavior. Depth eight is allowed and depth nine is the first refusal.
test("the guard visits exactly eight levels of launched commands", () => {
  const at = (depth) => splitCommands("xargs ".repeat(depth) + "git status");
  assert.equal(at(8).at(-1).program, "git");
  assert.throws(() => at(9), /commands nested too deeply/);
});

// Coverage of mixed operators. Removing the extra increment for an unmatched <<
// in scanClose was equivalent cleanup. The <<< branch already ran first, so the
// second < cannot start another << and visiting it changes no scanner state.
test("a substitution can mix a here-string and a quoted heredoc", () => {
  const input = "x=$(cat <<<word; cat <<'END'\n)\nEND\n)";
  assert.deepEqual(splitCommands(input).map((command) => command.program), ["cat", "cat"]);
  assert.deepEqual(rules(bash(input + "\ngit push -f")), ["D5"]);
});

test("256 a multiline here-string in a substitution leaves later commands intact", () => {
  assert.equal(bash("$(<<<x\n)\ngit push", { git: CLEAN }), null);
  assert.equal(bash("x=$(cat <<< hi\n)\ngit push origin feat"), null);
  assert.deepEqual(rules(bash("x=$(cat <<< hi\n)\ngit push -f")), ["D5"]);
  assert.deepEqual(rules(bash("x=$(cat << hi\n)\ngit push -f")), ["A5"]);
});

test("256 a push pointed at another repository cannot use the local branch", () => {
  for (const command of ["git --git-dir=x push", "git --git-dir x push origin HEAD", "GIT_DIR=x git push"]) {
    const ctx = fakeCtx(repo({ git: CLEAN }));
    const result = evaluate({ tool: "Bash", input: { command }, cwd: "/repo" }, ctx);
    assert.deepEqual(rules(result), ["A5"], command);
    assert.deepEqual(ctx.calls, [], command);
  }
  assert.equal(bash("git push", { git: CLEAN }), null);
  assert.equal(bash("GIT_DIR=x git push origin topic", { git: CLEAN }), null);
});

// --- Branch deletion ------------------------------------------------------------------------------

// Local branches as git reports them: `merged` and `pushed` hold nothing a remote lacks, `one` and
// `stacked` hold one and three commits no remote has, and `stacked` sits on top of `one`.
const BRANCHES = {
  "for-each-ref": ["m0 refs/heads/main", "m0 refs/heads/merged", "m0 refs/heads/$NAME", "p0 refs/heads/pushed", "u1 refs/heads/one", "u3 refs/heads/stacked", ""].join("\n"),
  "rev-list": ["u3 u2", "u2 u1", "u1 m0", ""].join("\n"),
};

test("git branch -D passes for a branch whose commits a remote has, and asks for one with commits nowhere else", () => {
  for (const command of ["git branch -D merged", "git branch -D merged pushed", "git branch --delete --force merged", "git branch -d -f merged", "git branch -D -- merged"]) {
    assert.equal(bash(command, { git: BRANCHES }), null, command);
  }
  const one = bash("git branch -D one", { git: BRANCHES });
  assert.deepEqual([one.decision, rules(one)], ["ask", ["A3"]]);
  assert.match(one.reason, /`one` \(1 commit\)/);
  assert.match(bash("git branch --delete --force stacked", { git: BRANCHES }).reason, /`stacked` \(3 commits\)/);
});

test("a delete of several branches asks only about the ones that would lose work", () => {
  const { reason } = bash("git branch -D merged stacked pushed one", { git: BRANCHES });
  assert.match(reason, /`stacked` \(3 commits\), `one` \(1 commit\)/);
  assert.doesNotMatch(reason, /merged|pushed/);
});

test("a branch the guard cannot read or find asks, and so does a git that does not answer", () => {
  for (const command of ["git branch -D gone", "git branch -D $NAME", "git branch -D merged $(git branch --merged)", "cd $SOMEWHERE && git branch -D merged"]) {
    assert.deepEqual(rules(bash(command, { git: BRANCHES })), ["A5"], command);
  }
  assert.match(bash("git branch -D merged gone", { git: BRANCHES }).reason, /`gone`/);
  assert.deepEqual(rules(bash("git branch -D merged", { git: {} })), ["A5"]);
  assert.deepEqual(rules(bash("git branch -D merged", { git: { ...BRANCHES, "rev-list": null } })), ["A5"]);
  // A readable loss is still named beside a name that could not be read.
  assert.deepEqual(rules(bash("git branch -D one gone", { git: BRANCHES })), ["A3", "A5"]);
});

// Git refuses to delete a branch that is checked out, so a commit matters once the command leaves it.
test("a branch delete asks when the same command could first have put commits on the branch", () => {
  const adding = ["git commit -am wip", "git merge --no-ff topic", "git pull origin topic", "git cherry-pick abc", "git revert HEAD", "git am p.patch", "git rebase topic", "git reset --hard abc"];
  for (const add of adding) {
    for (const leave of ["git switch main", "git checkout main"]) {
      const command = `git switch merged && ${add} && ${leave} && git branch -D merged`;
      assert.deepEqual(rules(bash(command, { git: { ...BRANCHES, status: "" } })), ["A5"], command);
    }
    // Still on that branch, git itself refuses to delete it.
    assert.equal(bash(`${add}; git log -1; git branch -D merged`, { git: { ...BRANCHES, status: "" } }), null, add);
  }
  assert.deepEqual(rules(bash("git -C ../wt commit -am wip && git worktree remove ../wt && git branch -D merged", { git: BRANCHES })), ["A5"]);
  // These move a branch that is not checked out.
  for (const move of ["git update-ref refs/heads/merged abc", "git branch -f merged one", "git branch --force merged one", "git branch -M one merged", "git branch -m one merged", "git branch -C one merged", "git checkout -B merged one", "git switch -C merged one", "git switch --force-create merged one"]) {
    assert.deepEqual(rules(bash(`${move} && git branch -D merged`, { git: { ...BRANCHES, status: "" } })), ["A5"], move);
  }
  // The ordinary cleanup after a merge, and one after a commit in a companion.
  for (const cleanup of ["git switch main && git fetch --prune && git pull --ff-only", "git checkout main && git merge --ff-only origin/main", "git -C private commit -qm notes", "git switch main && git pull --ff-only && git switch -c next", "git branch -d -f merged"]) {
    assert.equal(bash(`${cleanup} && git branch -D merged`, { git: BRANCHES }), null, cleanup);
  }
});

test("a branch delete asks when git may be reading another repository", () => {
  for (const command of [
    "git --git-dir=/other/.git branch -D merged",
    "GIT_DIR=/other/.git git branch -D merged",
    "export GIT_DIR=/other/.git; git branch -D merged",
    "env -C /other git branch -D merged",
    "env --chdir=/other git branch -D merged",
    "sudo -D /other git branch -D merged",
  ]) {
    assert.deepEqual(rules(bash(command, { git: BRANCHES })), ["A5"], command);
  }
});

test("PowerShell: a branch or a push argument in parentheses is a value the guard cannot read", () => {
  const ps = (command, git = BRANCHES) => rules(bash(command, { git, tool: "PowerShell" }));
  for (const command of ["git branch -D (git branch --list 't*')", "git branch -D ($b)", 'git branch -D ("one")', "git branch -D merged ($other)", "git branch -D merged $b", "git branch -D @names"]) {
    assert.deepEqual(ps(command), ["A5"], command);
  }
  assert.deepEqual(rules(bash("git branch -D", { git: BRANCHES })), ["A5"]);
  assert.deepEqual(ps("git branch -D merged"), []);
  assert.deepEqual(ps("(git branch -D one)"), ["A3"]);
  assert.deepEqual(ps("if ($x) { git branch -D one }"), ["A3"]);
  assert.deepEqual(ps("$out = (git push --force origin x)"), ["D5"]);
  // An unread refspec may be the current branch, so on `main` it asks as a bare push does.
  const on = (branch) => ({ ...REPOSITORIES["/repo"], "rev-parse": `${branch}\n` });
  const push = (command, branch, tool = "PowerShell") => rules(bash(command, { gitIn: { "/repo": on(branch) }, tool }));
  assert.deepEqual(push("git push origin (git branch --show-current)", "main"), ["A1"]);
  assert.deepEqual(push('git push -u origin "$(git branch --show-current)"', "main", "Bash"), ["A1"]);
  assert.deepEqual(push('git push -u origin "$(git branch --show-current)"', "feat/x", "Bash"), []);
});

test("git branch -d passes without a git call, and a forced delete of a remote-tracking ref asks", () => {
  const ctx = fakeCtx(repo({ git: BRANCHES }));
  assert.equal(evaluate({ tool: "Bash", input: { command: "git branch -d one" }, cwd: "/repo" }, ctx), null);
  assert.deepEqual(ctx.calls, []);
  for (const command of ["git branch -rD origin/merged", "git branch -D --remotes origin/merged"]) {
    assert.deepEqual(rules(bash(command, { git: BRANCHES })), ["A3"], command);
  }
});

test("a delete naming many branches costs the same git calls as one, and stays fast", () => {
  const names = Array.from({ length: 8000 }, (_, i) => `b${i}`);
  const git = {
    "for-each-ref": names.map((name, i) => `c${i} refs/heads/${name}\n`).join(""),
    "rev-list": names.map((_, i) => `c${i} c${i + 1}\n`).join(""),
  };
  const calls = (command) => {
    const ctx = fakeCtx(repo({ git }));
    const { value, ms } = timed(() => evaluate({ tool: "Bash", input: { command }, cwd: "/repo" }, ctx));
    assert.deepEqual(rules(value), ["A3"]);
    assert.ok(ms < 1000, `${ms.toFixed(0)} ms`);
    assert.ok(value.reason.length < 1000, "the prompt stays readable");
    return ctx.calls.length;
  };
  assert.equal(calls(`git branch -D ${names.join(" ")}`), calls("git branch -D b0"));
  assert.equal(calls("git branch -D b0; ".repeat(200)), calls("git branch -D b0"));
});

// --- Variables -----------------------------------------------------------------------------------

test("a variable set to a plain path earlier in the command is read as if it were written out", () => {
  // Each pushes main from the wiki, and asks when D is taken for the project instead.
  const known = [
    "D=/wiki; git -C $D push",
    'D="/wiki"\ngit -C "$D" push',
    "D='/wiki' && cd ${D} && git push",
    "export D=/wiki; cd $D; git push",
    "A=/; D=${A}wiki; git -C $D push",
    'A=/x B=/wiki; D="$B/."; git -C "$D" push',
    "D=/repo; D=/wiki; git -C $D push",
    "D=/wiki; (D=/repo); git -C $D push",
    "(D=/wiki; cd $D && git push)",
    "D=/repo; (D=/wiki; git -C $D push)",
    "D=/wiki; for x in a b; do git -C $D push; done",
    "D=/wiki; if test -d $D; then git -C $D push; fi",
    "cd /tmp && D=/wiki && git -C $D push",
    "cd /tmp && D=/wiki; git -C $D push",
    'D=/wiki; echo "$(git -C $D push)"',
    "D=/wiki; X=$(date); git -C $D push",
    "D=/wiki; trap 'rm -rf x' EXIT; git -C $D push",
    "GO='-C /wiki'; git $GO push",
    "bash -c 'D=/wiki; git -C $D push'",
    'D=/wiki; bash -c "git -C $D push"',
    "D=/wiki; eval git -C $D push",
    "D=/wiki; B=main; git -C $D push origin HEAD:$B",
    "[[ -d /x ]]; D=/wiki; git -C $D push",
  ];
  for (const command of known) {
    assert.equal(pushFrom("/repo", command), null, command);
    const project = command.replaceAll("/repo", "/none").replaceAll("wiki", "repo");
    assert.deepEqual(rules(pushFrom("/wiki", project)), ["A1"], project);
  }
  const home = { ...REPOSITORIES, "/home/me/wiki": REPOSITORIES["/wiki"] };
  for (const command of ["cd $HOME/wiki && git push", "D=~/wiki; git -C $D push", 'D="$HOME/wiki"; git -C "$D" push', "D=~; cd $D/wiki; git push"]) {
    assert.equal(pushFrom("/repo", command, home), null, command);
  }
});

test("a variable whose value is computed, conditional or set in a loop stays unknown", () => {
  const unknown = [
    "git -C $D push",
    "D=$(pwd); git -C $D push",
    "D=`pwd`; git -C $D push",
    "D=/wiki; D=$X/wiki; git -C $D push",
    "D=/wiki; D=${X:-/repo}; git -C $D push",
    "D=/wiki; D+=x; git -C $D push",
    "D=(/wiki /repo); git -C $D push",
    "D=/wiki; git -C ${D%/*} push",
    "D=/wiki; git -C ${D:0:1} push",
    "D=/wiki; if test -f x; then D=/repo; fi; git -C $D push",
    "D=/wiki; test -f x && D=/repo; git -C $D push",
    "test -f x && D=/wiki; git -C $D push",
    "test -f x && D=/wiki || git -C $D push",
    "cd /tmp && test -f x && D=/wiki; git -C $D push",
    "! cd /tmp && D=/wiki; git -C $D push",
    "cd /tmp || D=/wiki; git -C $D push",
    "D=/repo; test -f x || D=/wiki; git -C $D push",
    "test -f x || D=/wiki && git -C $D push",
    "D=/repo; test -f x || { echo; D=/wiki; }; git -C $D push",
    "test -f x || { echo; } && D=/wiki; git -C $D push",
    "test -f x &&\n D=/wiki; git -C $D push",
    "D=/wiki; for D in /repo; do git -C $D push; done",
    "D=/wiki; for x in 1 2; do git -C $D push; D=/repo; done",
    "D=/wiki; while true; do git -C $D push; for y in 1; do D=/repo; done; done",
    "D=/wiki; while read -r D; do git -C $D push; done < list",
    "D=/wiki; for ((D=1; D<3; D++)); do git -C $D push; done",
    "D=/wiki; case x in a) D=/repo;; esac; git -C $D push",
    "D=/wiki; (D=/wiki; case x in x) D=/repo;; esac; git -C $D push)",
    "D=/wiki; f() { D=/repo; }; f; git -C $D push",
    "f() { D=/repo; }; D=/wiki; f; git -C $D push",
    "D=/wiki; ((D = 5)); git -C $D push",
    "D=/repo; echo x | D=/wiki; git -C $D push",
    "D=/repo; echo x | D=/wiki && git -C $D push",
    "(false) && D=/wiki; git -C $D push",
    "D=/repo; test -f x || { echo }; D=/wiki; }; git -C $D push",
    "(case y in x) echo; D=/wiki;; esac; git -C $D push)",
    "case y in x) echo; D=/wiki;; esac; git -C $D push",
    "function f { D=/repo; }; D=/wiki; f; git -C $D push",
    "D=/wiki; read -r D < f; git -C $D push",
    "D=/wiki; printf -v D %s /repo; git -C $D push",
    "D=/wiki; unset D; git -C $D push",
    "D=/wiki; declare D=/repo; git -C $D push",
    "declare -l D; D=/wiki; git -C $D push",
    "D=/wiki; eval 'D=/repo'; git -C $D push",
    "D=/wiki; . ./env.sh; git -C $D push",
    "D=/wiki; source env.sh; git -C $D push",
    "D=/wiki; : $((D = 5)); git -C $D push",
    "D=/wiki | cat; git -C $D push",
    "D=/wiki & git -C $D push",
    "D=/wiki && sleep 1 & git -C $D push",
    "D=/wiki git -C $D push",
    "env D=/wiki; git -C $D push",
    "D=/wiki env; git -C $D push",
    "sudo D=/wiki; git -C $D push",
    "D=/wiki; trap 'D=/repo' DEBUG; git -C $D push",
    "D=/wiki; bash -c 'git -C $D push'",
    'bash -c "D=/wiki; git -C $D push"',
    "bash <<EOF\nD=/wiki; git -C $D push\nEOF\n",
    "(D=/wiki); git -C $D push",
    'D="~/wiki"; git -C $D push',
    "D=~you/wiki; git -C $D push",
    "D=$'/wiki\\x2e'; git -C $D push",
    "D=; git -C /wiki/$D push",
    "IFS=/; D=/wiki; git -C $D push",
    '"D=/wiki"; git -C $D push',
    "export D; git -C $D push",
    "A=/repo; export A=/wiki D=$A; git -C $X push",
    "PWD=/wiki; cd /repo; git -C $PWD push",
  ];
  // The last is where an escape in `$'...'` would point if it were taken as written.
  const gitIn = { ...REPOSITORIES, "/home/me/wiki": REPOSITORIES["/wiki"], "/wiki/x2e": REPOSITORIES["/wiki"] };
  for (const command of unknown) assert.deepEqual(rules(pushFrom("/repo", command, gitIn)), ["A5"], command);
  // `export` reads every value before it sets any.
  assert.deepEqual(rules(pushFrom("/wiki", "A=/repo; export A=/wiki D=$A; git -C $D push")), ["A1"]);
  // PowerShell's variables are not read.
  assert.deepEqual(rules(bash("$D = '/wiki'; git -C $D push", { gitIn, tool: "PowerShell" })), ["A5"]);
});

test("a value read from a variable meets every rule: git's, gh's, the repository's and its protected paths", () => {
  const files = { "/repo/docs/agents/guard.md": GUARD_MD, "/repo/.env": "SECRET=1" };
  const cases = [
    ["F=--force; git push $F origin feat/x", "deny", ["D5"]],
    ["G=git; $G push -f origin feat/x", "deny", ["D5"]],
    ["GH_FLAGS='--merge --admin'; gh pr merge 12 $GH_FLAGS", "deny", ["D6"]],
    ["WHAT=reset; supabase db $WHAT", "deny", ["R"]],
    ["E=.env; rm -f $E", "ask", ["P"]],
    ["E=/repo; rm -rf $E/private", "ask", ["P"]],
    ["E=/repo/.env; echo x > $E", "ask", ["P"]],
    ["B=one; git branch -D $B", "ask", ["A3"]],
  ];
  for (const [command, decision, expected] of cases) {
    const result = bash(command, { files, git: BRANCHES });
    assert.deepEqual([result?.decision, rules(result)], [decision, expected], command);
  }
  assert.equal(bash("B=merged; git branch -D $B", { files, git: BRANCHES }), null);
  assert.equal(bash("E=/elsewhere/.env; rm -f $E", { files }), null);
  // Quoted, a value with a space stays one word.
  assert.equal(bash('M="fix --force"; git push origin "$M"', { files }), null);
});

test("on Windows, a variable's path resolves as the path written out does", () => {
  const ctx = fakeCtx({ platform: "win32", root: "C:/repo", gitIn: { "C:/repo": REPOSITORIES["/repo"], "C:/dev/wiki": REPOSITORIES["/wiki"], "C:/Users/me/wiki": REPOSITORIES["/wiki"] } });
  const push = (command) => rules(evaluate({ tool: "Bash", input: { command }, cwd: "C:\\repo" }, ctx));
  assert.deepEqual(push('S="C:/dev/wiki"; cd "$S" && git push'), []);
  assert.deepEqual(push("S=/c/dev; git -C $S/wiki push"), []);
  assert.deepEqual(push("S='C:\\dev'; git -C \"$S\\wiki\" push"), []);
  assert.deepEqual(push('git -C "$HOME/wiki" push'), []);
  // Git Bash's own root has no drive the guard can know.
  assert.deepEqual(push("S=/tmp/wiki; git -C $S push"), ["A5"]);
});

test("values that grow past the limit become unknown, instead of growing without end", () => {
  assert.deepEqual(rules(pushFrom("/repo", `A=xxxxxxxxxx; ${"A=$A$A; ".repeat(60)}git -C $A push`)), ["A5"]);
});

// Past its budget the guard must stop asking git, so it answers before the hook is killed.
test("git is not called once the time budget is spent", () => {
  const here = path.dirname(guardPath);
  assert.match(defaultContext({ gitBudget: Infinity }).git(here, ["--version"]), /^git version/);
  assert.equal(defaultContext({ gitBudget: 0 }).git(here, ["--version"]), null);
  // The budget runs from the process's start, so one as long as the process has run is spent.
  assert.equal(defaultContext({ gitBudget: performance.now() }).git(here, ["--version"]), null);
});

// --- A directory change that may not have happened -------------------------------------------------

test("a cd that may have been skipped, or ran in a subshell, leaves the directory unknown", () => {
  const unsure = [
    "git pull && cd /wiki; git push origin main",
    "git pull && cd /wiki || git push origin main",
    'if [ -n "$CI" ]; then cd /wiki; fi; git push origin main',
    "if test -f x; then cd /wiki; else git push origin main; fi",
    "if test -f x; then :; elif cd /wiki; then :; else git push origin main; fi",
    "false || cd /wiki; git push origin main",
    "false || cd /wiki && git push origin main",
    "false || { cd /wiki; }; git push origin main",
    "f() { cd /wiki; }; git push origin main",
    "f() { cd /repo; }; cd /wiki; f; git push origin main",
    "cd /wiki & git push origin main",
    "cd /wiki && sleep 1 & git push origin main",
    "cd /wiki; for x in 1 2; do git push origin main; cd /repo; done",
    "cd /wiki; for x in 1 2; do (git push origin main); cd /repo; done",
    "case y in x) cd /wiki;; esac; git push origin main",
    "(case y in x) cd /wiki;; esac; git push origin main)",
    "case y in x) echo; cd /wiki;; esac; git push origin main",
    "case y in (x) echo; cd /wiki;; esac; git push origin main",
    "if test -f x; then cd /wiki; elif git push origin main; then :; fi",
    "cd /wiki && (cd /repo) & git push origin main",
    "cd /wiki; pushd /repo; pushd /wiki; test -f x && popd; popd; git push origin main",
    "cd /wiki; eval 'cd /repo'; git push origin main",
    "git pull && pushd /wiki; git push origin main",
    "git pull && cd /wiki; (git push origin main)",
    "git pull && cd /wiki; echo; git push origin main",
  ];
  for (const command of unsure) assert.deepEqual(rules(pushFrom("/repo", command)), ["A5"], command);
  // In bash a piped `cd` moves only its own subshell, so the push is still the project's.
  assert.deepEqual(rules(pushFrom("/repo", "cd /wiki | cat; git push origin main")), ["A1"]);
  assert.deepEqual(rules(pushFrom("/repo", "echo x | cd /wiki; git push origin main")), ["A1"]);
  for (const command of ["if ($x) { Set-Location /wiki }; git push origin main", "Set-Location /wiki; foreach ($r in 1, 2) { git push origin main; Set-Location /repo }"]) {
    assert.deepEqual(rules(bash(command, { gitIn: REPOSITORIES, tool: "PowerShell" })), ["A5"], command);
  }
});

test("a cd that certainly ran, or that the command depends on, still counts", () => {
  const sure = [
    "cd /wiki; git push origin main",
    "cd /wiki && git push origin main",
    "cd /wiki || exit 1; git push origin main",
    "git status && cd /wiki && git push origin main",
    "if test -d /wiki; then cd /wiki; git push origin main; fi",
    "if cd /wiki; then git push origin main; fi",
    "for x in 1 2; do cd /wiki; git push origin main; done",
    "false || { cd /wiki; git push origin main; }",
    "git pull && cd /repo; cd /wiki; git push origin main",
    "git status; (test -f x && cd /repo; ls); cd /wiki; git push origin main",
    "cd /wiki; (git pull && cd /repo; ls); git push origin main",
    "cd /wiki; for x in 1 2; do (cd /repo; ls); git push origin main; done",
    "f() { echo; }; cd /wiki; git push origin main",
    "case x in x) cd /repo;; esac; cd /wiki && git push origin main",
  ];
  for (const command of sure) assert.equal(pushFrom("/repo", command), null, command);
  for (const command of ["Set-Location /wiki; git push origin main", "if ($x) { Set-Location /wiki; git push origin main }", "Set-Location /wiki | Out-Null; git push origin main"]) {
    assert.equal(bash(command, { gitIn: REPOSITORIES, tool: "PowerShell" }), null, command);
  }
  // The same tracking decides where the dirty check looks.
  assert.deepEqual(rules(bash("test -f x && cd sub; git reset --hard", { git: CLEAN })), ["A5"]);
  assert.equal(bash("cd sub; git reset --hard", { git: CLEAN }), null);
});

// --- Edits ---------------------------------------------------------------------------------------

const AGENTS = [
  "# Rules",
  "",
  "Our own rule.",
  "",
  "<!-- shared:flow -->",
  "Shared text.",
  "<!-- /shared:flow -->",
  "",
  "Shared text.",
  "",
].join("\n");

test("Codex matches repeated lines after the patch anchor and earlier hunks", () => {
  const root = "/work/project";
  const text = [
    "# Rules", "", "Our own rule.", "",
    "<!-- shared:flow -->", "", "  Example", "Shared text.", "<!-- /shared:flow -->",
    "", "Example", "Shared text.", "",
  ].join("\n");
  const ctx = fakeCtx({ root, dirs: [`${root}/.git`], files: { [`${root}/AGENTS.md`]: text } });
  const patch = (hunks) =>
    codexCall(codexCalls.linux.edit, ctx, `*** Begin Patch\n*** Update File: AGENTS.md\n${hunks}\n*** End Patch`);

  assert.equal(patch("@@ # Rules\n-"), null);
  assert.equal(patch("@@ Shared text.\n-Shared text.\n+local"), null);
  assert.deepEqual(rules(patch("@@ <!-- shared:flow -->\n-")), ["D4"]);
  assert.equal(patch("@@ <!-- /shared:flow -->\n-Shared text.\n+local"), null);
  assert.deepEqual(rules(patch("@@ Our own rule.\n-Shared text.\n+changed")), ["D4"]);
  assert.equal(patch("@@\n <!-- /shared:flow -->\n+after\n@@\n-Shared text.\n+local"), null);
  assert.equal(patch("@@\n-Shared text.\n+local\n*** End of File"), null);
  assert.equal(patch("@@\n-Example  \n+local"), null);
  assert.deepEqual(rules(patch("@@\n- Example\n+changed")), ["D4"]);
  assert.equal(patch("@@\n-Example\n+local"), null);
  assert.deepEqual(rules(patch("@@\n-  Example\n+changed")), ["D4"]);
  assert.equal(patch("@@\n+before\n <!-- shared:flow -->"), null);
});

test("Codex patches distinguish protected replacements from edits and deny changes inside shared blocks", () => {
  const root = "/work/project";
  const patch = (body, session) => {
    const files = {
      [`${root}/AGENTS.md`]: AGENTS,
      [`${root}/secret`]: "original",
      [`${root}/docs/agents/guard.md`]: "## Protected paths\n\n- `^secret$` — keep it\n",
    };
    if (session) files[`${root}/.git/deliver/run.json`] = JSON.stringify({ session });
    const ctx = fakeCtx({ root, dirs: [`${root}/.git`], files });
    return codexCall(codexCalls.linux.edit, ctx, `*** Begin Patch\n${body}\n*** End Patch`);
  };
  assert.equal(patch("*** Update File: secret\n@@\n-original\n+changed"), null);
  assert.equal(outcome(patch("*** Delete File: secret")), "ask");
  assert.equal(outcome(patch("*** Add File: secret\n+replacement", "session-1")), "deny");
  assert.equal(outcome(patch("*** Update File: src\n*** Move to: secret", "other")), "ask");
  assert.equal(outcome(patch("*** Update File: secret\n*** Move to: dest", "session-1")), "deny");
  assert.deepEqual(rules(patch("*** Delete File: AGENTS.md")), ["D4"]);
  const update = "*** Update File: AGENTS.md\n@@\n";
  assert.deepEqual(rules(patch(update + " <!-- shared:flow -->\n+added\n Shared text.")), ["D4"]);
  assert.deepEqual(rules(patch(update + "-Shared text.\n+new\n <!-- /shared:flow -->")), ["D4"]);
  assert.deepEqual(rules(patch(update + "-Our own rule.\n+local\n@@\n-<!-- shared:flow -->")), ["D4"]);
  assert.equal(patch(update + "-Our own rule.\n+local\n \n <!-- shared:flow -->"), null);
  assert.equal(patch(update + " <!-- /shared:flow -->\n \n-Shared text.\n+local"), null);
});

function edit(tool, input, options = {}) {
  const ctx = fakeCtx(repo(options));
  return evaluate({ tool, input, cwd: "/repo" }, ctx);
}

test("edits to generated mirrors and lock-listed installs are denied, by any spelling of the path", () => {
  const lock = JSON.stringify({ version: 1, skills: { ship: { source: "jwh3times/skills" } } });
  const files = { "/repo/skills-lock.json": lock };
  assert.deepEqual(rules(edit("Edit", { file_path: "/repo/.claude/skills/ship/SKILL.md" })), ["D1"]);
  assert.deepEqual(rules(edit("Write", { file_path: ".codex/agents/a.toml" })), ["D2"]);
  assert.deepEqual(rules(edit("MultiEdit", { file_path: "/repo/.agents/skills/ship/SKILL.md", edits: [] }, { files })), ["D3"]);
  assert.equal(edit("Edit", { file_path: "/repo/.agents/skills/local/SKILL.md" }, { files }), null);
  assert.equal(edit("Edit", { file_path: "/repo/skills/ship/SKILL.md" }, { files }), null);

  const win = fakeCtx({
    platform: "win32",
    dirs: ["C:/dev/skills/.git"],
    files: { "C:/dev/skills/scripts/sync-agents.mjs": "", "C:/dev/skills/skills-lock.json": lock },
  });
  const winEdit = (file_path) => evaluate({ tool: "Edit", input: { file_path }, cwd: "C:\\dev\\skills" }, win);
  assert.deepEqual(rules(winEdit("C:\\dev\\skills\\.Claude\\Skills\\ship\\SKILL.md")), ["D1"]);
  assert.deepEqual(rules(winEdit("c:\\DEV\\skills\\.agents\\skills\\Ship\\x.md")), ["D3"]);
});

test("a worktree's root is its own, and a repository that generates no mirrors is left alone", () => {
  const ctx = fakeCtx({
    files: { "/wt/f/.git": "gitdir: x", "/wt/f/scripts/sync-agents.mjs": "" },
    dirs: ["/repo/.git"],
  });
  assert.deepEqual(rules(evaluate({ tool: "Edit", input: { file_path: "/wt/f/.claude/skills/a/SKILL.md" } }, ctx)), ["D1"]);
  const plain = fakeCtx({ dirs: ["/other/.git"] });
  assert.equal(evaluate({ tool: "Edit", input: { file_path: "/other/.claude/skills/a/SKILL.md" } }, plain), null);
  assert.equal(evaluate({ tool: "Edit", input: { file_path: "/home/me/.claude/skills/a/SKILL.md" } }, plain), null);
});

test("the generated Codex registration survives patches and writes while project hooks stay editable", () => {
  const file = ".codex/hooks.json";
  const entry = {
    matcher: "Bash|apply_patch",
    hooks: [{ type: "command", command: 'node "$(git rev-parse --show-toplevel)/scripts/guard.mjs" --codex', timeout: 10 }],
  };
  const own = { matcher: "Bash", hooks: [{ type: "command", command: "node local.mjs" }] };
  const json = (...entries) => JSON.stringify({ hooks: { PreToolUse: entries } }, null, 2);
  const current = json(entry, own);
  const files = { ["/repo/" + file]: current, "/repo/scripts/guard.mjs": "" };
  const ctx = fakeCtx(repo({ files }));
  const patch = (body) => evaluate({
    tool: "apply_patch", cwd: "/repo", input: { command: "*** Begin Patch\n" + body + "\n*** End Patch" },
  }, ctx);
  const update = "*** Update File: " + file + "\n";
  const change = (word, replacement) => {
    const line = current.split("\n").find((s) => s.includes(word));
    return "@@\n-" + line + "\n+" + line.replace(word, replacement);
  };
  const local = change("local.mjs", "project.mjs");
  assert.deepEqual(rules(patch("*** Delete File: " + file)), ["D8"]);
  assert.deepEqual(rules(patch(update + "*** Move to: backup.json")), ["D8"]);
  assert.deepEqual(rules(patch(update + change("--codex", "--check"))), ["D8"]);
  assert.deepEqual(rules(patch(update + change("timeout", "other") + "\n" + local)), ["D8"]);
  assert.deepEqual(rules(patch(update + change("Bash|apply_patch", "Bash"))), ["D8"]);
  assert.equal(patch(update + local), null);
  assert.equal(patch(update + '@@\n   "hooks": {\n+    "PostToolUse": [],\n     "PreToolUse": ['), null);
  assert.deepEqual(rules(patch(update + "@@\n+invalid trailing text")), ["D8"]);
  assert.deepEqual(rules(patch(update + "@@\n-not found\n+changed")), ["D8"]);
  const write = (content) => edit("Write", { file_path: file, content }, { files });
  assert.deepEqual(rules(write(json(own))), ["D8"]);
  assert.equal(write(json(own, entry)), null);
  assert.equal(write(json({ ...entry, hooks: [...entry.hooks, ...own.hooks] })), null);
  const edits = [
    { old_string: "local.mjs", new_string: "project.mjs" },
    { old_string: "apply_patch", new_string: "Edit" },
  ];
  assert.deepEqual(rules(edit("MultiEdit", { file_path: file, edits }, { files })), ["D8"]);
  assert.equal(edit("MultiEdit", { file_path: file, edits: edits.slice(0, 1) }, { files }), null);
  const replace = (old_string, new_string) => edit("Edit", { file_path: file, old_string, new_string }, { files });
  assert.deepEqual(rules(replace("PreToolUse", "PostToolUse")), ["D8"]);
  assert.equal(replace("local.mjs", "project.mjs"), null);
  assert.equal(edit("Write", { file_path: file, content: "{}" }, { files: { ["/repo/" + file]: json(own) } }), null);
});

test("an Edit overlapping a shared block in AGENTS.md is denied; one outside it passes", () => {
  const files = { "/repo/AGENTS.md": AGENTS };
  const agentsEdit = (input, tool = "Edit", extra = files) =>
    rules(edit(tool, { file_path: "/repo/AGENTS.md", ...input }, { files: extra }));
  assert.deepEqual(agentsEdit({ old_string: "Our own rule.", new_string: "x" }), []);
  assert.deepEqual(agentsEdit({ old_string: "<!-- shared:flow -->\nShared", new_string: "x" }), ["D4"]);
  assert.deepEqual(agentsEdit({ old_string: "rule.\n\n<!-- sha", new_string: "x" }), ["D4"]);
  assert.deepEqual(agentsEdit({ old_string: "-->\n\nShared text.", new_string: "x" }), ["D4"]);
  // Not unique: with replace_all every occurrence counts, and one is inside the block.
  assert.deepEqual(agentsEdit({ old_string: "Shared text.", new_string: "x", replace_all: true }), ["D4"]);
  assert.deepEqual(agentsEdit({ edits: [{ old_string: "Our own", new_string: "x" }, { old_string: "Shared text.\n<!--", new_string: "y" }] }, "MultiEdit"), ["D4"]);
  assert.deepEqual(agentsEdit({ old_string: "Shared text.", new_string: "x" }, "Edit", { "/repo/AGENTS.md": AGENTS.replaceAll("\n", "\r\n") }), ["D4"]);
  assert.deepEqual(agentsEdit({ old_string: "Our own\r\nrule", new_string: "x" }, "Edit", { "/repo/AGENTS.md": AGENTS.replace("own rule", "own\r\nrule") }), []);
});

test("a Write to AGENTS.md is denied only when it changes a shared block", () => {
  const files = { "/repo/AGENTS.md": AGENTS };
  const write = (content) => rules(edit("Write", { file_path: "/repo/AGENTS.md", content }, { files }));
  assert.deepEqual(write(AGENTS.replace("Our own rule.", "A new rule.")), []);
  assert.deepEqual(write(AGENTS.replace("Shared text.\n<!-- /", "Edited.\n<!-- /")), ["D4"]);
  assert.deepEqual(write("# Rules\n"), ["D4"]);
  assert.deepEqual(rules(edit("Write", { file_path: "/repo/AGENTS.md", content: "# New\n" })), []);
});

// --- Repository rules ----------------------------------------------------------------------------

const WRAPPERS_MD = `## Git wrappers

- \`cst git\` — runs Git with whatever follows.
- \`cst\` — runs Git for every first word it does not answer itself.

## Ask commands

- \`^cst git reset\\b\` — only for a stale landing.

## Deny commands

- \`^git push\\b\` — push with \`cst push\`.
`;

const GUARD_MD = [
  "# Guard",
  "",
  "Prose under the title is someone else's.",
  "",
  "## Deny commands",
  "",
  "- `supabase db reset` — it wipes the local database,",
  "  seeded by hand.",
  "- `^docker volume (rm|prune)` — volumes hold the data.",
  "",
  "## Ask commands",
  "",
  "- `^supabase db push$` — a bare push targets the linked project.",
  "",
  "## Protected paths",
  "",
  "- `^\\.env(\\..*)?$` — local secrets.",
  "- `^private/$` — the companion checkout.",
  "",
  "## Notes",
  "",
  "Anything at all.",
].join("\n");

test("guard.md parses its three headings, continuations and none; other headings are ignored", () => {
  const settings = parseGuardSettings(GUARD_MD);
  assert.deepEqual(settings.deny.map((r) => [r.pattern, r.reason, r.line]), [
    ["supabase db reset", "it wipes the local database, seeded by hand.", 7],
    ["^docker volume (rm|prune)", "volumes hold the data.", 9],
  ]);
  assert.equal(settings.ask.length, 1);
  assert.equal(settings.protected.length, 2);
  assert.deepEqual(parseGuardSettings(WRAPPERS_MD).wrappers.map((w) => [w.words, w.line]), [
    [["cst", "git"], 3],
    [["cst"], 4],
  ]);
  assert.deepEqual(parseGuardSettings("## Deny commands\n\nnone\n"), emptySettings());
  assert.deepEqual(parseGuardSettings("# Guard\r\n"), emptySettings());
});

// A wrapper's first word is read as a program name, as a command's first word is, so `cst.exe git`
// and `/usr/local/bin/cst git` list the same wrapper as `cst git` (skills#169).
test("a Git wrapper's first word is a program name: .exe and a path name the same wrapper", () => {
  const prefixes = ["cst.exe git", "/usr/local/bin/cst git"];
  const wrappersMd = (...list) => `## Git wrappers\n\n${list.map((p) => `- \`${p}\` — runs Git.\n`).join("")}`;
  assert.deepEqual(parseGuardSettings(wrappersMd(...prefixes)).wrappers.map((w) => w.words), [
    ["cst", "git"],
    ["cst", "git"],
  ]);
  // Listed either way, the wrapper still meets a command spelled `cst git`.
  for (const prefix of prefixes) {
    const files = { "/repo/docs/agents/guard.md": wrappersMd(prefix) };
    assert.deepEqual(rules(bash("cst git push --force origin feat/x", { files, git: DIRTY })), ["D5"], prefix);
  }
});

test("#281: an indented rule cannot become part of the preceding reason", () => {
  for (const heading of ["Deny commands", "Ask commands", "Protected paths", "Git wrappers"]) {
    const section = "## " + heading + "\n";
    const first = section + "- `a` - b\n";
    assert.throws(() => parseGuardSettings(section + "  orphan"), /guard\.md:2:/);
    assert.throws(() => parseGuardSettings(first + "unindented prose"), /guard\.md:3:/);
    for (const line of [" - `c` - d", "\t* item", "  + item", "  1. item", "  2) item", " `c` - d", " `c` -- d", " `c` – d", " `c` — d"]) {
      assert.throws(() => parseGuardSettings(first + line), /guard\.md:3:/, heading + line);
    }
    const settings = parseGuardSettings(first + "  `c` --flag takes\n  -d or\n  --dry-run");
    assert.equal(Object.values(settings).flat()[0].reason, "b `c` --flag takes -d or --dry-run");
  }
});

test("a malformed guard.md throws, naming the line", () => {
  const bad = [
    ["## Deny commands\n\n- supabase db reset — no backticks\n", /guard\.md:3: expected `none` or a bullet/],
    ["## Deny commands\n\n- `(unclosed` — bad\n", /guard\.md:3: invalid regex/],
    ["## Ask commands\n\nnone\n- `x` — y\n", /guard\.md:4: '## Ask commands' says `none`/],
    ["## Ask commands\n\n## Deny commands\nnone\n", /guard\.md:1: '## Ask commands' has no value/],
    ["## Ask commands\nnone\n## Ask commands\nnone\n", /guard\.md:3: '## Ask commands' appears twice/],
    ["## Protected paths\n\nSome prose.\n", /guard\.md:3:/],
    ["## Git wrappers\n\n- cst — no backticks\n", /guard\.md:3: expected `none` or a bullet `- \\`<command prefix>\\` — <reason>`/],
  ];
  for (const [text, pattern] of bad) assert.throws(() => parseGuardSettings(text), pattern, text);
});

test("repository rules deny, ask and protect paths, matched on the command with prefixes stripped", () => {
  const files = { "/repo/docs/agents/guard.md": GUARD_MD, "/repo/.env": "SECRET=1" };
  assert.deepEqual(rules(bash("npx supabase db reset", { files })), ["R"]);
  assert.equal(bash("npx supabase db reset", { files }).decision, "deny");
  assert.equal(bash("FOO=1 docker.exe volume prune -f", { files }).decision, "deny");
  assert.equal(bash("supabase db push", { files }).decision, "ask");
  assert.equal(bash("supabase db push --local", { files }), null);
  assert.equal(bash("rm -f .env", { files }).decision, "ask");
  assert.equal(bash("cd private/.. && rm -rf private", { files }).decision, "ask");
  assert.equal(bash("rm -rf dist", { files }), null);
  assert.equal(edit("Write", { file_path: "/repo/.env", content: "" }, { files }).decision, "ask");
  assert.equal(edit("Edit", { file_path: "/repo/.env", old_string: "1", new_string: "2" }, { files }), null);
  const unparsed = bash("supabase db reset 'open", { files });
  assert.equal(unparsed.decision, "ask");
});

// A Git wrapper runs Git with the words after it, so the shared git rules read those words as
// git's, while repository rules still match the command as written: causet's ask rule names
// `cst git reset`, and its `^git push` deny must not catch `cst git push` (skills#92).
test("a Git wrapper's commands meet the shared git rules; repository rules match them as written", () => {
  const files = { "/repo/docs/agents/guard.md": WRAPPERS_MD, "/repo/src/a.js": "" };
  const dirty = { files, git: { ...DIRTY, ...BRANCHES } };
  const shared = [
    ["push --force origin feat/x", "deny", ["D5"]],
    ["push origin main", "ask", ["A1"]],
    ["push origin --delete feat/x", "ask", ["A2"]],
    ["branch -D one", "ask", ["A3"]],
    ["checkout -- src/a.js", "ask", ["A4"]],
    ["restore src/a.js", "ask", ["A4"]],
    ["clean -fdx", "ask", ["A4c"]],
  ];
  for (const [args, decision, expected] of shared) {
    for (const command of [`cst git ${args}`, `cst ${args}`, `cst.exe git ${args}`]) {
      const result = bash(command, dirty);
      assert.equal(result?.decision, decision, command);
      assert.deepEqual(rules(result), expected, command);
    }
  }
  assert.deepEqual(rules(bash("cst git reset --hard", dirty)), ["A4", "R"]);
  assert.deepEqual(rules(bash("cst reset --hard", dirty)), ["A4"]);
  assert.deepEqual(rules(bash("git push origin feat/x", dirty)), ["R"]);
  for (const harmless of [
    "cst git status",
    "cst log --oneline",
    "cst push --no-records -u origin feat/x",
    "cst commit -m x --generated-by y",
    "cst branch feat/y origin/main",
    "cst reset --hard",
  ]) {
    assert.equal(bash(harmless, harmless.includes("reset") ? { files, git: CLEAN } : dirty), null, harmless);
  }
  // A wrapper comes from the setting; without it, `cst` is just a program.
  assert.equal(bash("cst git reset --hard", { git: DIRTY }), null);
  // The longest prefix wins wherever it is listed.
  const reversed = { "/repo/docs/agents/guard.md": "## Git wrappers\n\n- `cst` — a.\n- `cst git` — b.\n" };
  assert.deepEqual(rules(bash("cst git push --force origin feat/x", { files: reversed, git: DIRTY })), ["D5"]);
  // Text that cannot be parsed asks when a wrapper, of one word or two, runs a risky git subcommand.
  assert.match(bash("cst push --force 'open", dirty).reason, /Could not parse[^\n]*cst push --force/);
  assert.match(bash("cst git push --force 'open", dirty).reason, /Could not parse[^\n]*cst git push --force/);
  // A wrapped `git rm` meets the protected paths as `git rm` does.
  const protectedMd = `${WRAPPERS_MD}\n## Protected paths\n\n- \`^\\.env$\` — the local secrets.\n`;
  const withEnv = { files: { "/repo/docs/agents/guard.md": protectedMd, "/repo/.env": "" }, git: CLEAN };
  for (const command of ["git rm .env", "cst git rm .env", "cst rm -f .env"]) {
    assert.equal(bash(command, withEnv)?.decision, "ask", command);
  }
  assert.equal(bash("cst rm --cached .env", withEnv), null);
  // The dirty check reads the directory a wrapped `-C` names.
  const ctx = fakeCtx(repo(dirty));
  evaluate({ tool: "Bash", input: { command: "cst git -C ../other reset --hard" }, cwd: "/repo" }, ctx);
  assert.ok(ctx.calls.some((call) => call.startsWith("/other: git status")), ctx.calls.join("\n"));
});

test("git -C after a wrapper moves the directory its dirty check reads", () => {
  const { wrappers } = parseGuardSettings(WRAPPERS_MD);
  const dirs = (text) => resolveDirs(splitCommands(text), "/repo", { platform: "linux", home: "/home/me", wrappers });
  assert.deepEqual(dirs("cst git -C ../other status; cst -C x status"), ["/other", "/repo/x"]);
  assert.deepEqual(resolveDirs(splitCommands("cst git -C ../other status"), "/repo", { platform: "linux" }), ["/repo"]);
});

// --- Windows warnings ----------------------------------------------------------------------------

test("each Windows warning fires only for the Bash tool on win32", () => {
  const cases = [
    ["W1", "node -e \"console.log('a\\\\b')\""],
    ["W2", `cat <<'EOF' > x.md\nuse \`code\`\nEOF\n`],
    ["W2", `cat <<'EOF' > x.md\n${"line\n".repeat(101)}EOF\n`],
    ["W3", "gh api x | jq .name"],
    ["W4", 'gh pr create --title t --body "Some prose"'],
    ["W5", "grep -c $'\\x00' file.txt"],
    ["W6", "python script.py"],
  ];
  for (const [rule, command] of cases) {
    const found = splitCommands(command).flatMap((c) => windowsWarnings(c, { platform: "win32", tool: "Bash" }));
    assert.deepEqual(found.map((f) => f.rule), [rule], command);
    assert.deepEqual(splitCommands(command).flatMap((c) => windowsWarnings(c, { platform: "linux", tool: "Bash" })), [], command);
    assert.deepEqual(splitCommands(command).flatMap((c) => windowsWarnings(c, { platform: "win32", tool: "PowerShell" })), [], command);
  }
  for (const command of ["node -e \"console.log(1)\"", "gh pr create --body-file b.md", "grep -cP '\\x00' f", ".venv/Scripts/python x.py", "cat <<EOF\nshort\nEOF\n"]) {
    const found = splitCommands(command).flatMap((c) => windowsWarnings(c, { platform: "win32", tool: "Bash" }));
    assert.deepEqual(found, [], command);
  }
});

test("a warning alone is context with no permission decision", () => {
  const ctx = fakeCtx({ platform: "win32", root: "C:/repo", dirs: ["C:/repo/.git"] });
  const result = evaluate({ tool: "Bash", input: { command: "gh api x | jq ." }, cwd: "C:\\repo" }, ctx);
  assert.equal(outcome(result), "warn");
  const out = JSON.parse(render(result));
  assert.deepEqual(Object.keys(out.hookSpecificOutput).sort(), ["additionalContext", "hookEventName"]);
});

// --- Output --------------------------------------------------------------------------------------

test("deny beats ask, warnings ride along, and allow is never emitted", () => {
  const f = (level, rule) => ({ level, rule, reason: rule });
  assert.equal(decide([f("ask", "A1"), f("deny", "D5"), f("warn", "W3")]).decision, "deny");
  assert.equal(decide([f("ask", "A1"), f("warn", "W3")]).decision, "ask");
  assert.equal(decide([f("ask", "A1"), f("ask", "A1")]).reason, "[guard A1] A1");
  assert.equal(decide([]), null);
  const both = JSON.parse(render(decide([f("deny", "D5"), f("warn", "W3")])));
  assert.deepEqual(both, {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: "[guard D5] D5",
      additionalContext: "[guard W3] W3",
    },
  });
  assert.equal(render(null), "");
  assert.equal(render({ decision: "allow", reason: "x", context: null }), "");
  assert.equal(render({ decision: "ask", reason: "x", context: null }, "PostToolUse"), "");
  for (const command of ["git push --force", "git status", "gh pr merge 1 --admin", "rm -rf /"]) {
    assert.doesNotMatch(render(bash(command)), /allow/);
  }
});

test("parsePayload rejects what is not a payload object", () => {
  assert.throws(() => parsePayload(""), /not a JSON hook payload/);
  assert.throws(() => parsePayload("[1]"), /payload object/);
  assert.deepEqual(parsePayload('{"tool_name":"Bash","tool_input":{"command":"ls"},"cwd":"/r","session_id":"s"}'), {
    tool: "Bash",
    input: { command: "ls" },
    cwd: "/r",
    session: "s",
    mode: null,
  });
  assert.equal(parsePayload('{"permission_mode":"auto"}').mode, "auto");
  assert.equal(parsePayload('{"permission_mode":7}').mode, null);
  assert.equal(parsePayload('{"permission_mode":""}').mode, null);
  assert.equal(parsePayload('{"session_id":""}').session, null);
  assert.equal(parsePayload('{"session_id":7}').session, null);
  assert.equal(edit("Read", { file_path: "/repo/.claude/skills/x" }), null);
});

// --- Delivery runs -------------------------------------------------------------------------------

const RECORD = "/repo/.git/deliver/run.json";
const RUN = { [RECORD]: '{"session":"runner","startedAt":"2026-12-26T09:00:00.000Z"}' };
const duringRun = (command, session, extra = {}) => bash(command, { git: DIRTY, files: RUN, session, ...extra });

test("during a delivery run, what the guard would have asked is denied to the session that owns it", () => {
  const result = duringRun("git reset --hard", "runner");
  assert.equal(result.decision, "deny");
  assert.match(result.reason, /delivery run/);
  assert.ok(result.reason.includes(bash("git reset --hard", { git: DIRTY }).reason), "keeps what it would have asked");
  assert.match(result.reason, /park the ticket/);
});

test("another session in the same clone still gets the prompt during a delivery run", () => {
  assert.deepEqual(duringRun("git reset --hard", "someone-else"), bash("git reset --hard", { git: DIRTY }));
});

test("an edit rule's prompt is denied during a delivery run too", () => {
  const files = { ...RUN, "/repo/docs/agents/guard.md": "## Protected paths\n\n- `^keep\\.txt$` — kept.\n", "/repo/keep.txt": "x" };
  const write = (session) =>
    evaluate({ tool: "Write", input: { file_path: "/repo/keep.txt", content: "y" }, cwd: "/repo", session }, fakeCtx(repo({ files })));
  assert.equal(outcome(write("runner")), "deny");
  assert.equal(outcome(write("someone-else")), "ask");
});

test("a delivery run changes no denial, warning or silence", () => {
  for (const command of ["git push --force origin feat/x", "gh pr merge 1 --squash", "gh pr merge 1 --merge", "ls"]) {
    assert.deepEqual(duringRun(command, "runner"), bash(command, { git: DIRTY }), command);
  }
});

test("a worktree reads the run record of the clone it belongs to", () => {
  const inWorktree = (pointer, commondir) => {
    const files = { "/wt/.git": `gitdir: ${pointer}\n`, "/repo/.git/worktrees/wt/commondir": `${commondir}\n`, ...RUN };
    const ctx = fakeCtx({ root: "/wt", files, git: DIRTY });
    return outcome(evaluate({ tool: "Bash", input: { command: "git reset --hard" }, cwd: "/wt", session: "runner" }, ctx));
  };
  assert.equal(inWorktree("/repo/.git/worktrees/wt", "../.."), "deny");
  assert.equal(inWorktree("../repo/.git/worktrees/wt", "/repo/.git"), "deny");
});

test("an unreadable commondir cannot hide a delivery run from a linked worktree", () => {
  const own = "/repo/.git/worktrees/wt";
  const pointer = `${own}/commondir`;
  const files = { "/wt/.git": `gitdir: ${own}\n`, ...RUN };
  const check = (extra) => fakeCtx({ root: "/wt", files: { ...files, ...extra }, git: DIRTY });
  assert.deepEqual(deliveryRun(check({ [pointer]: "../..\n" }), "runner"), { active: true, problem: null });
  // A genuinely absent pointer is normal for a separate Git directory.
  assert.deepEqual(deliveryRun(check({}), "runner"), { active: false, problem: null });
  for (const value of [null, "  \n"]) {
    const ctx = check({ [pointer]: value });
    const result = deliveryRun(ctx, "someone-else");
    assert.equal(result.active, true);
    assert.ok(result.problem.includes(pointer));
    const payload = { tool: "Bash", input: { command: "git reset --hard" }, session: "runner" };
    assert.equal(outcome(evaluate(payload, ctx)), "deny");
  }
});

test("a submodule reads the run record of its own Git directory, not its parent repository's", () => {
  const resetIn = (gitDir) => {
    const files = { "/repo/sub/.git": "gitdir: ../.git/modules/sub\n", [`${gitDir}/deliver/run.json`]: RUN[RECORD] };
    const ctx = fakeCtx({ root: "/repo/sub", files, git: DIRTY });
    return outcome(evaluate({ tool: "Bash", input: { command: "git reset --hard" }, cwd: "/repo/sub", session: "runner" }, ctx));
  };
  assert.equal(resetIn("/repo/.git/modules/sub"), "deny");
  assert.equal(resetIn("/repo/.git"), "ask");
});

test("a worktree made through a network path reads its clone's run record", () => {
  const shared = "//server/share/repo/.git";
  const files = {
    "C:/wt/.git": `gitdir: ${shared}/worktrees/wt\n`,
    [`${shared}/worktrees/wt/commondir`]: "../..\n",
    [`${shared}/deliver/run.json`]: RUN[RECORD],
  };
  const ctx = fakeCtx({ platform: "win32", root: "C:/wt", files, git: DIRTY });
  const payload = { tool: "Bash", input: { command: "git reset --hard" }, cwd: "C:\\wt", session: "runner" };
  assert.equal(outcome(evaluate(payload, ctx)), "deny");
});

test("a run record the guard cannot read counts as a run in every session, and says how to clear it", () => {
  for (const text of ["", "{", "null", "[]", "{}", '{"session":""}', '{"session":7}']) {
    const result = duringRun("git reset --hard", "anyone", { files: { [RECORD]: text } });
    assert.equal(result.decision, "deny", JSON.stringify(text));
    assert.match(result.reason, /cannot be read/);
    assert.match(result.reason, /deliver\.mjs end --force/);
    assert.ok(result.reason.includes(RECORD));
  }
  // There, but unreadable: a folder in its place, or a permission error.
  assert.equal(outcome(duringRun("git reset --hard", "anyone", { files: {}, dirs: [RECORD] })), "deny");
});

test("a call that names no session counts as the run's own", () => {
  assert.equal(outcome(duringRun("git reset --hard", null)), "deny");
  assert.equal(outcome(bash("git reset --hard", { git: DIRTY })), "ask");
});

test("only the helper as the Node entry script proves the guard and reports the permission mode", () => {
  const input = { command: "node .agents/skills/deliver/deliver.mjs prove-guard" };
  const payload = parsePayload(JSON.stringify({ tool_name: "Bash", tool_input: input, session_id: "runner", permission_mode: "auto" }));
  const result = evaluate(payload, fakeCtx(repo()));
  assert.equal(result.decision, "deny");
  assert.ok(result.reason.includes('--session runner --permission-mode auto --guarded "/repo"'));
  assert.equal(bash("node scripts/show.mjs deliver.mjs prove-guard"), null);
  assert.equal(bash("node scripts/show.mjs .agents/skills/deliver/deliver.mjs prove-guard"), null);
  assert.equal(outcome(bash("node -- deliver.mjs prove-guard")), "deny");
});

test("the command that proves the guard is on is always denied, with the session id", () => {
  const prove = "node .agents/skills/deliver/deliver.mjs prove-guard";
  for (const files of [{}, RUN, { [RECORD]: "{" }]) {
    const result = bash(prove, { files, session: "abc-123" });
    assert.equal(result.decision, "deny");
    assert.match(result.reason, /guard is on/);
    assert.match(result.reason, /session id: abc-123\. /);
  }
  assert.match(bash(prove).reason, /session id: unknown\. .*--session unknown --permission-mode unknown /);
  const ps = "node.exe C:\\repo\\.agents\\skills\\deliver\\deliver.mjs prove-guard";
  assert.match(bash(ps, { tool: "PowerShell", session: "abc" }).reason, /session id: abc\. /);
  assert.match(bash(`cd sub && ${prove}`, { session: "abc" }).reason, /session id: abc\. /);
  for (const other of ["node .agents/skills/deliver/deliver.mjs status", "echo deliver.mjs prove-guard", "node x.mjs prove-guard"]) {
    assert.equal(bash(other, { session: "abc" }), null, other);
  }
});

// --- Spawned, as Claude Code runs it -------------------------------------------------------------

// The guard reads `docs/agents/guard.md` from the repository it sits in, so a spawned test runs a
// copy inside its own temporary repository: the host repository's rules never reach the result.
function runGuard(root, input, args = []) {
  return spawnSync(process.execPath, [path.join(root, "scripts", "guard.mjs"), ...args], { input, encoding: "utf8" });
}

function withRepo(fn) {
  const root = mkdtempSync(path.join(tmpdir(), "guard-"));
  try {
    execFileSync("git", ["init", "-q", "-b", "feat/x"], { cwd: root });
    mkdirSync(path.join(root, "scripts"));
    writeFileSync(path.join(root, "scripts", "sync-agents.mjs"), "");
    copyFileSync(guardPath, path.join(root, "scripts", "guard.mjs"));
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const hookOutput = (result) => (result.stdout ? JSON.parse(result.stdout).hookSpecificOutput : null);

test("spawned: bad stdin asks, and the exit code is 0", () => {
  withRepo((root) => {
    const result = runGuard(root, "not json");
    assert.equal(result.status, 0);
    const out = hookOutput(result);
    assert.equal(out.permissionDecision, "ask");
    assert.match(out.permissionDecisionReason, /guard failed/);
  });
});

test("spawned: a guard that fails during a delivery run denies instead of asking", () => {
  withRepo((root) => {
    mkdirSync(path.join(root, ".git", "deliver"));
    writeFileSync(path.join(root, ".git", "deliver", "run.json"), '{"session":"runner"}');
    const out = hookOutput(runGuard(root, "not json"));
    assert.equal(out.permissionDecision, "deny");
    assert.match(out.permissionDecisionReason, /guard failed/);
  });
});

test("spawned: a guard that cannot read its surroundings never lets the call through", () => {
  withRepo((root) => {
    const run = (broken, input, ...args) =>
      spawnSync(process.execPath, ["--import", `data:text/javascript,${broken}`, path.join(root, "scripts", "guard.mjs"), ...args], { input, encoding: "utf8" });
    const judged = (broken, command, session) => {
      const input = JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: root, session_id: session });
      return hookOutput(run(broken, input))?.permissionDecision;
    };
    const deletedFolder = "process.cwd=()=>{throw new Error('uv_cwd')}";
    assert.equal(judged(deletedFolder, "git push --force origin feat/x"), "deny");
    assert.equal(judged(deletedFolder, "git clean -xfd"), "ask");
    const noHome = "import os from 'node:os';os.homedir=()=>{throw new Error('no home')}";
    assert.equal(judged(noHome, "git push --force origin feat/x"), "ask");

    mkdirSync(path.join(root, ".git", "deliver"));
    writeFileSync(path.join(root, ".git", "deliver", "run.json"), '{"session":"runner"}');
    assert.equal(judged(noHome, "git clean -xfd", "runner"), "deny");
    assert.equal(judged(noHome, "git clean -xfd", "someone-else"), "ask");
    const query = run(noHome, "", "--delivery-run", "runner");
    assert.deepEqual(JSON.parse(query.stdout), { active: true, problem: null });
  });
});

test("spawned: a repository's own hook gets the guard's answer about a run", () => {
  withRepo((root) => {
    const ask = (...session) => {
      const result = runGuard(root, "", ["--delivery-run", ...session]);
      assert.equal(result.status, 0);
      return JSON.parse(result.stdout);
    };
    const record = path.join(root, ".git", "deliver", "run.json");
    assert.deepEqual(ask("runner"), { active: false, problem: null });
    mkdirSync(path.dirname(record));
    writeFileSync(record, '{"session":"runner"}');
    assert.deepEqual(ask("runner"), { active: true, problem: null });
    assert.deepEqual(ask("someone-else"), { active: false, problem: null });
    assert.equal(ask().active, true);
    assert.equal(ask("").active, true);
    writeFileSync(record, "{");
    const unreadable = ask("someone-else");
    assert.equal(unreadable.active, true);
    assert.match(unreadable.problem, /cannot be read/);
  });
});

test("spawned: a mirror edit and a force-push are denied, and a dirty reset asks, in a real repository", () => {
  withRepo((root) => {
    const payload = (tool, input) => JSON.stringify({ tool_name: tool, tool_input: input, cwd: root });
    const mirror = runGuard(root, payload("Edit", { file_path: path.join(root, ".claude", "skills", "x", "SKILL.md") }));
    assert.equal(mirror.status, 0);
    assert.equal(hookOutput(mirror).permissionDecision, "deny");
    const push = runGuard(root, payload("Bash", { command: "git push --force origin feat/x" }));
    assert.equal(hookOutput(push).permissionDecision, "deny");

    assert.equal(runGuard(root, payload("Bash", { command: "git reset --hard" })).stdout, "");
    writeFileSync(path.join(root, "a.txt"), "a\n");
    execFileSync("git", ["add", "a.txt"], { cwd: root, stdio: "ignore" });
    const reset = runGuard(root, payload("PowerShell", { command: "git reset --hard" }));
    assert.equal(hookOutput(reset).permissionDecision, "ask");
  });
});

// Git's own answers, not faked ones: what a remote holds, where a remote points, what a worktree is.
test("spawned: branch deletes and pushes to main are judged by what real repositories hold", () => {
  withRepo((root) => {
    const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, stdio: "ignore" });
    const beside = path.join(root, "beside");
    const upstream = path.join(beside, "upstream.git");
    mkdirSync(beside);
    git(beside, "init", "-q", "--bare", "upstream.git");
    git(root, "remote", "add", "origin", upstream);
    git(root, "commit", "-q", "--allow-empty", "-m", "base");
    git(root, "branch", "merged");
    git(root, "push", "-q", "origin", "feat/x:main");
    git(root, "switch", "-q", "-c", "unpushed");
    git(root, "commit", "-q", "--allow-empty", "-m", "one");
    git(root, "commit", "-q", "--allow-empty", "-m", "two");
    git(root, "switch", "-q", "feat/x");
    git(root, "remote", "set-url", "origin", "https://github.com/me/project.git");
    // A worktree of the project on `main`, with its own copy of the guard, and a companion.
    const worktree = path.join(beside, "worktree");
    git(root, "worktree", "add", "-q", "-b", "main", worktree);
    mkdirSync(path.join(worktree, "scripts"));
    copyFileSync(guardPath, path.join(worktree, "scripts", "guard.mjs"));
    const companion = path.join(beside, "companion");
    git(beside, "init", "-q", "-b", "main", "companion");
    git(companion, "commit", "-q", "--allow-empty", "-m", "notes");
    git(companion, "remote", "add", "origin", "git@github.com:me/project-notes.git");

    const run = (cwd, command, from = root) => {
      const out = hookOutput(runGuard(from, JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd })));
      return [out?.permissionDecision ?? null, ...rules({ reason: out?.permissionDecisionReason })];
    };
    assert.deepEqual(run(root, "git branch -D merged"), [null]);
    assert.deepEqual(run(root, "git branch -D merged unpushed"), ["ask", "A3"]);
    const reason = hookOutput(runGuard(root, JSON.stringify({ tool_name: "Bash", tool_input: { command: "git branch -D merged unpushed" }, cwd: root }))).permissionDecisionReason;
    assert.match(reason, /`unpushed` \(2 commits\)/);
    assert.deepEqual(run(root, "git branch -D nowhere"), ["ask", "A5"]);
    // The guard in the checkout or in the worktree, and the push from either.
    for (const from of [root, worktree]) {
      assert.deepEqual(run(worktree, "git push", from), ["ask", "A1"]);
      assert.deepEqual(run(root, "git push origin HEAD:main", from), ["ask", "A1"]);
      assert.deepEqual(run(companion, "git push", from), [null]);
    }
    const quoted = companion.replaceAll("\\", "/");
    assert.deepEqual(run(root, `C="${quoted}"; cd "$C" && git push origin main`), [null]);
    assert.deepEqual(run(root, `W="${worktree.replaceAll("\\", "/")}"; cd "$W" && git push origin main`), ["ask", "A1"]);
  });
});

test("spawned: --post warns about a NUL byte; a tool that does not match prints nothing", () => {
  withRepo((root) => {
    const file = path.join(root, "out.txt");
    writeFileSync(file, "a\u0000b");
    const post = runGuard(root, JSON.stringify({ tool_name: "Write", tool_input: { file_path: file }, cwd: root }), ["--post"]);
    assert.equal(post.status, 0);
    const out = hookOutput(post);
    assert.equal(out.hookEventName, "PostToolUse");
    assert.match(out.additionalContext, /NUL byte/);
    assert.equal(out.permissionDecision, undefined);
    writeFileSync(file, "clean\n");
    assert.equal(runGuard(root, JSON.stringify({ tool_name: "Write", tool_input: { file_path: file } }), ["--post"]).stdout, "");
    const read = runGuard(root, JSON.stringify({ tool_name: "Read", tool_input: { file_path: file }, cwd: root }));
    assert.deepEqual([read.status, read.stdout], [0, ""]);
  });
});

// Review finding 5: the spawned guard must apply its own repository's rules, not the host's.
test("spawned: the guard applies the guard.md of the repository it sits in", () => {
  withRepo((root) => {
    mkdirSync(path.join(root, "docs", "agents"), { recursive: true });
    writeFileSync(path.join(root, "docs", "agents", "guard.md"), "## Deny commands\n\n- `^echo marker-7f3a` — a rule only this temporary repository has.\n");
    const payload = JSON.stringify({ tool_name: "Bash", tool_input: { command: "echo marker-7f3a" }, cwd: root });
    const out = hookOutput(runGuard(root, payload));
    assert.equal(out?.permissionDecision, "deny");
    assert.match(out.permissionDecisionReason, /only this temporary repository/);
  });
});

test("spawned: #281: --check names the line of a nested rule", () => {
  withRepo((root) => {
    mkdirSync(path.join(root, "docs", "agents"), { recursive: true });
    const text = "## Deny commands\n\n- `tool one` — first\n  - `tool two` — second\n";
    writeFileSync(path.join(root, "docs", "agents", "guard.md"), text);
    const check = runGuard(root, "", ["--check"]);
    assert.equal(check.status, 1);
    assert.match(check.stderr, /guard\.md:4:/);
  });
});

// Review finding 4, end to end: a malformed guard.md warns at run time but fails --check.
test("spawned: a malformed guard.md leaves the universal rules working and fails --check", () => {
  withRepo((root) => {
    mkdirSync(path.join(root, "docs", "agents"), { recursive: true });
    writeFileSync(path.join(root, "docs", "agents", "guard.md"), "## Deny commands\n\nnot a bullet\n");
    const payload = (command) => JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: root });
    const status = hookOutput(runGuard(root, payload("git status")));
    assert.equal(status.permissionDecision, undefined);
    assert.match(status.additionalContext, /\[guard G\] docs\/agents\/guard\.md:3:/);
    assert.equal(hookOutput(runGuard(root, payload("git push --force"))).permissionDecision, "deny");
    const check = runGuard(root, "", ["--check"]);
    assert.equal(check.status, 1);
    assert.match(check.stderr, /guard\.md:3:/);
  });
});

// --- Review findings, one test each --------------------------------------------------------------

test("finding 1: a heredoc inside $(...) is read as bash reads it, and message words are not commands", () => {
  const commit = "git commit -m \"$(cat <<'EOF'\nfix: don't push the branch\nEOF\n)\"";
  assert.equal(bash(commit, { git: DIRTY }), null);
  assert.equal(bash(commit.replace("don't push", "a) push"), { git: DIRTY }), null);
  assert.deepEqual(splitCommands(commit).map((c) => c.program), ["cat", "git"]);
  // Unparseable text asks only for a risky subcommand in command position.
  assert.equal(bash('git commit -m "fix: don\'t push the branch'), null);
  assert.equal(bash('echo "open: then git push the branch and reset --hard'), null);
  assert.deepEqual(rules(bash("echo hi; git push -f origin x 'open")), ["A5"]);
  assert.deepEqual(rules(bash("cd sub && git -C .. reset --hard \"open")), ["A5"]);
});

const PROTECTED_MD = "## Protected paths\n\n- `^\\.env(\\..*)?$` — local secrets.\n- `^private/$` — the companion.\n- `^docs/agents/x$` — kept by hand.\n";

test("finding 2: removing the root, a folder above it, or a folder holding a protected path asks", () => {
  const files = { "/repo/docs/agents/guard.md": PROTECTED_MD };
  for (const command of ["rm -rf .", "rm -rf *", "cd sub && rm -rf ..", "rm -rf /", "rm -rf docs", "rm -rf docs/agents", "rm -rf private"]) {
    assert.deepEqual([...new Set(rules(bash(command, { files })))], ["P"], command);
  }
  for (const command of ["rm -rf dist", "rm -rf docs/other", "rm -f .envrc.bak", "rm -rf node_modules/*"]) {
    assert.equal(bash(command, { files }), null, command);
  }
  assert.equal(bash("rm -rf .", {}), null);
});

test("finding 3: copies, writes, redirects and git rm onto a protected path ask", () => {
  const files = { "/repo/docs/agents/guard.md": PROTECTED_MD };
  const asks = [
    ["cp x .env", "Bash"],
    ["echo x > .env", "Bash"],
    ["echo x >> .env.local", "Bash"],
    ["cat a>.env", "Bash"],
    ["> .env", "Bash"],
    ["printf x | tee -a .env", "Bash"],
    ["git rm .env", "Bash"],
    ["git -C sub/.. rm -r private", "Bash"],
    ["Set-Content .env 'x'", "PowerShell"],
    ["'x' | Out-File -FilePath .env", "PowerShell"],
    ["Copy-Item a .env -Force", "PowerShell"],
    ["echo x > .env", "PowerShell"],
  ];
  for (const [command, tool] of asks) assert.deepEqual(rules(bash(command, { files, tool })), ["P"], command);
  const passes = [
    ["cp .env .env-copy-elsewhere/x", "Bash"],
    ["git rm --cached .env", "Bash"],
    ["git status > /dev/null 2>&1", "Bash"],
    ["git status > $null", "PowerShell"],
    ["cat .env", "Bash"],
  ];
  for (const [command, tool] of passes) assert.equal(bash(command, { files, tool }), null, command);
});

test("finding 4: guard.md takes hyphens, en dashes, * bullets, `none` and discover:; a malformed one only warns", () => {
  const settings = parseGuardSettings(
    [
      "## Deny commands",
      "",
      "- `a` - hyphen.",
      "* `b` – en dash.",
      "- `c` -- double hyphen.",
      "",
      "## Ask commands",
      "",
      "`none`",
      "",
      "## Protected paths",
      "",
      "discover: from workspace.md",
    ].join("\n"),
  );
  assert.deepEqual(settings.deny.map((rule) => [rule.pattern, rule.reason]), [["a", "hyphen."], ["b", "en dash."], ["c", "double hyphen."]]);
  assert.deepEqual([settings.ask, settings.protected], [[], []]);

  const files = { "/repo/docs/agents/guard.md": "## Deny commands\n\nnot a bullet\n" };
  const status = bash("git status", { files });
  assert.equal(status.decision, null);
  assert.match(status.context, /\[guard G\] docs\/agents\/guard\.md:3:.*universal rules apply/);
  const push = bash("git push --force", { files });
  assert.equal(push.decision, "deny");
  assert.match(push.context, /\[guard G\]/);
  assert.equal(edit("Edit", { file_path: "/repo/.claude/skills/a/SKILL.md" }, { files }).decision, "deny");
});

test("finding 6: popd and Pop-Location return to the directory pushd left", () => {
  const dirs = (text, shell = "bash") => resolveDirs(splitCommands(text, shell), "/repo", { platform: "linux" });
  assert.deepEqual(dirs("pushd ../clean && git status; popd; git reset --hard"), ["/clean", "/clean", "/repo", "/repo"]);
  assert.deepEqual(dirs("pushd a; pushd b; popd; git status"), ["/repo/a", "/repo/a/b", "/repo/a", "/repo/a"]);
  assert.deepEqual(dirs("popd; git status"), [null, null]);
  assert.deepEqual(dirs("Push-Location sub; Pop-Location; git status", "powershell"), ["/repo/sub", "/repo", "/repo"]);
  const ctx = fakeCtx(repo({ git: DIRTY }));
  const result = evaluate({ tool: "Bash", input: { command: "pushd ../clean && git status; popd; git reset --hard" }, cwd: "/repo" }, ctx);
  assert.deepEqual(rules(result), ["A4"]);
  assert.deepEqual(ctx.calls, ["/repo: git status --porcelain --untracked-files=normal"]);
});

test("finding 7: an unquoted < or > ends the word before it, so cat<<EOF is a heredoc", () => {
  assert.deepEqual(splitCommands("cat<<EOF > x.txt\ngit reset --hard\nEOF\n").map((c) => c.words.join(" ")), ["cat"]);
  assert.equal(bash("cat<<EOF > x.txt\ngit reset --hard\nEOF\n", { git: DIRTY }), null);
  assert.deepEqual(splitCommands("echo x>f 2>&1").map((c) => c.words.join(" ")), ["echo x"]);
});

test("finding 8: git checkout -, @ and @{-N} switch branches on a dirty tree", () => {
  for (const command of ["git checkout -", "git checkout @{-1}", "git checkout @"]) {
    assert.equal(bash(command, { git: DIRTY }), null, command);
  }
  assert.deepEqual(rules(bash("git checkout -- -", { git: DIRTY })), ["A4"]);
});

test("finding 9: the D3 reason names the lock entry's own source", () => {
  const lock = (source) => ({ "/repo/skills-lock.json": JSON.stringify({ version: 1, skills: { tdd: { source } } }) });
  const reason = (source) => edit("Edit", { file_path: "/repo/.agents/skills/tdd/SKILL.md" }, { files: lock(source) }).reason;
  assert.match(reason("mattpocock/skills"), /`mattpocock\/skills`/);
  assert.doesNotMatch(reason("mattpocock/skills"), /jwh3times/);
  assert.match(reason("."), /Edit `skills\/tdd\/` here and run `npm run build`/);
});

test("finding 10: cmd //c, Git Bash's spelling of cmd /c, is unwrapped", () => {
  for (const command of ["cmd //c git push -f origin x", "cmd.exe /C git push -f origin x", "cmd /s //C git push -f origin x"]) {
    assert.deepEqual(rules(bash(command)), ["D5"], command);
  }
});

// --- Linear time on adversarial input (CodeQL js/redos) ------------------------------------------

function timed(fn) {
  const started = performance.now();
  const value = fn();
  return { value, ms: performance.now() - started };
}

test("the unparseable-text check is linear on CodeQL's adversarial strings, and still decides right", () => {
  const shapes = [`git${" -C --".repeat(5000)}`, `git -${"-- -".repeat(5000)}`];
  for (const shape of shapes) {
    const plain = timed(() => bash(`${shape} 'open`));
    assert.ok(plain.ms < 200, `${shape.slice(0, 12)}...: ${plain.ms.toFixed(0)} ms`);
    assert.equal(plain.value, null);
    const risky = timed(() => bash(`${shape} push --force 'open`));
    assert.ok(risky.ms < 200, `${shape.slice(0, 12)}... push: ${risky.ms.toFixed(0)} ms`);
    assert.deepEqual(rules(risky.value), ["A5"]);
  }
  // The same subcommands are still found past prefixes, paths, -C and -c.
  for (const command of ["FOO=1 sudo /usr/bin/git -C x -c a=b reset --hard 'open", "gh -R o/r pr merge 1 'open", "git.exe push 'open"]) {
    assert.deepEqual(rules(bash(command)), ["A5"], command);
  }
  assert.equal(bash("git -C x status 'open"), null);
});

test("the other text-scanning paths stay fast on long adversarial input", () => {
  const n = 20000;
  const files = { "/repo/AGENTS.md": `${"<!-- shared:a -->\n".repeat(n)}text\n` };
  const cases = [
    [
      "W5 grep",
      () => {
        const raw = `grep -c ${"$'\\01".repeat(n)}`;
        const command = { program: "grep", words: ["grep", "-c"], raw, heredocs: [] };
        assert.deepEqual(windowsWarnings(command, { platform: "win32", tool: "Bash" }), []);
      },
    ],
    ["variables", () => splitCommands(`echo ${"$a".repeat(n)}`)],
    ["assignments", () => bash(`${"D=/x; ".repeat(n / 4)}${"cd $D; ".repeat(10)}git push`)],
    ["assignments, then subshells", () => bash(`${Array.from({ length: n / 8 }, (_, i) => `D${i}=/x; `).join("")}${"(D=/x); ".repeat(n / 8)}`)],
    ["loops that move", () => bash("for x in a; do cd /x; done; ".repeat(n / 20))],
    ["PowerShell blocks that move", () => bash(`${"if ($x) { cd /x; ".repeat(n / 20)}${"} ".repeat(n / 20)}`, { tool: "PowerShell" })],
    ["loops one after another", () => bash("for x in a; do D=/x; done; ".repeat(n / 20))],
    ["nested loops", () => bash(`${"for x in a; do D=/x; ".repeat(n / 10)}${"done; ".repeat(n / 10)}`)],
    ["values that double", () => bash(`A=xxxxxxxxxx; ${"A=$A$A; ".repeat(60)}git -C $A push`)],
    ["a long value used often", () => bash(`A=${"x".repeat(4000)}; echo ${"$A".repeat(n)}`)],
    ["heredoc starts in $()", () => bash(`echo "$(cat ${"<<".repeat(n)}`)],
    ["guard.md heading", () => parseGuardSettings(`## ${" ".repeat(n)}#${" ".repeat(n)}x\n`)],
    ["guard.md bullet", () => assert.throws(() => parseGuardSettings(`## Deny commands\n\n- \`${"` ".repeat(n)}\n`))],
    ["AGENTS.md openers", () => edit("Write", { file_path: "/repo/AGENTS.md", content: "x" }, { files })],
  ];
  for (const [name, fn] of cases) {
    const { ms } = timed(fn);
    assert.ok(ms < 200, `${name}: ${ms.toFixed(0)} ms`);
  }
});

test("a shared block is found past an opener that never closes, and an opener inside a block is part of it", () => {
  const unclosed = ["<!-- shared:a -->", "stray", "<!-- shared:b -->", "body", "<!-- /shared:b -->", ""].join("\n");
  const files = { "/repo/AGENTS.md": unclosed };
  assert.deepEqual(rules(edit("Edit", { file_path: "/repo/AGENTS.md", old_string: "body", new_string: "x" }, { files })), ["D4"]);
  assert.deepEqual(rules(edit("Edit", { file_path: "/repo/AGENTS.md", old_string: "stray", new_string: "x" }, { files })), []);
});

test("a rethrown error keeps the error it replaces as its cause", () => {
  assert.throws(() => parsePayload("{"), (error) => error.cause instanceof SyntaxError);
  assert.throws(
    () => parseGuardSettings("## Deny commands\n\n- `(` — bad.\n"),
    (error) => /invalid regex/.test(error.message) && error.cause instanceof SyntaxError,
  );
});

test("classifyEdit needs no settings argument", () => {
  const ctx = fakeCtx(repo());
  assert.deepEqual(classifyEdit("Edit", { file_path: "/repo/src/a.js" }, { cwd: "/repo", ctx }), []);
});
