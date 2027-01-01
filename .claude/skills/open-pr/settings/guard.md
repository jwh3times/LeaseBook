<!-- Generated from settings/guard.md in jwh3times/skills by scripts/build-settings.mjs; edit it there. -->
# Topic: guard

`docs/agents/guard.md` — the commands and paths this repository's guard stops, on top of the rules
it applies everywhere, and the wrappers whose commands those rules read as Git's.
Each setting below is a `##` heading in that file. The guard ignores other headings and prose.

`node scripts/sync-agents.mjs` registers `scripts/guard.mjs` before shell commands and file edits
in Claude Code (`.claude/settings.json`) and Codex (`.codex/hooks.json`). In Codex, open `/hooks`
in the trusted project, review the command and script, trust the guard and open a fresh session.
Codex skips an untrusted entry, silently under `codex exec`. Review and trust it again when its
entry changes. Editing the script alone takes effect without another trust prompt.

In Codex CLI 0.180.0 only denials stop a call. An `ask` lets the call proceed without a guard
prompt. During a delivery run the guard converts those questions to denials as described below.
Codex calls its shell `Bash` even on Windows, where the guard reads PowerShell. For `apply_patch`
the guard checks every file, including both paths of a rename.

Everywhere, the guard denies force-pushes, `gh pr merge` with `--admin`, `--squash`, `--rebase` or
`--auto`, edits to generated files, and the `deliver` skill's `prove-guard` command, which exists to be
denied. It asks only when something could be lost, or when it cannot
tell: a push that lands on this project's own `main` (not a wiki's or a companion's), a delete on a
remote, a `git branch -D` of commits no remote has or of a remote-tracking ref, and a command that
discards uncommitted work or, as `git clean -x` does, ignored files. A Bash variable set to plain
text earlier in the same command is read as that text, here and by the rules below.

Every value is `none` (or a `discover:` value, which sets no rules) or a bulleted list, one rule
per bullet:

```markdown
- `<regex>` — <reason>, continued on indented lines when long.
```

Start each rule at the left margin. A bullet may start with `-` or `*`, and its dash may be an
em dash, an en dash, a hyphen or two hyphens. The regex uses JavaScript syntax and contains no
backticks. Under `Git wrappers` the backticked text is a command prefix instead.

Indent only the continuation of a reason. The guard rejects indented lines that start with a
list marker (including numbered ones) or a backticked pattern or prefix followed by a dash.

For a malformed rule or regex, `node scripts/guard.mjs --check` and
`node scripts/sync-agents.mjs --check` fail and name the line. Until you fix it, the guard
applies only its universal rules and says why in a warning on every call. The guard helps
prevent accidents. It provides no sandbox. A rule catches a command as written, never every
way to reach the same effect.

**During a delivery run** (the `deliver` skill), nobody is there to answer, so whatever the guard would
have asked is denied, for the session that owns the run and its subagents. The reason still says
what it would have asked, and tells the agent to park the ticket if it cannot go on without it.
Other sessions in the clone keep their usual behavior. A run record the guard
cannot read counts as a run in every session; the denial says how to clear it.

A repository's own hook that asks gets the same answer from the guard, and should deny instead of
asking when `active` is `true`. Pass the `session_id` from the hook's input, and give the script's full
path, since a hook can run from any folder (`repository` here is the root of the checkout):

```bash
node "$repository/scripts/guard.mjs" --delivery-run "$session_id"   # {"active":false,"problem":null}
```

`problem` holds the text to show when the record cannot be read. A hook that gets no answer should
take `active` as `true`: a wrong denial parks a ticket, and a wrong prompt stalls the run.

## Deny commands

- **Read by:** `scripts/guard.mjs`
- **Value:** `none`, or rules for commands that are never run here, each with what it destroys. A
  regex is matched against each simple command with its quotes removed, the prefixes that only
  run it (`VAR=x`, `env`, `sudo`) dropped, the program's path and `.exe` dropped, and its words
  joined by single spaces: `npx supabase db reset` is matched as written, so an unanchored
  `supabase db reset` catches it. The guard also checks the commands that `xargs` and the `find`
  actions `-exec`, `-execdir`, `-ok` and `-okdir` run. For example, `^git push\b` matches
  `xargs git push origin` because the guard checks `git push origin` separately. A match is
  denied, and the reason goes to the agent.
- **Default:** none.
- **Discover:** the **Never run** commands under `Dev stack` in `docs/agents/workspace.md`, and
  the destructive commands the README's local-development section warns about (volume deletes,
  database resets, deploys that only CI runs).

## Ask commands

- **Read by:** `scripts/guard.mjs`
- **Value:** `none`, or rules matched like `Deny commands`. A match returns `ask` with the reason.
  Claude Code prompts the user. Codex lets the command through. Both deny it in a delivery run.
- **Default:** none.
- **Discover:** the commands `docs/agents/workspace.md` and the README say need care rather than
  never running (a push to a linked remote database, a stack stopped in a way that loses data).

## Protected paths

- **Read by:** `scripts/guard.mjs`
- **Value:** `none`, or rules for paths where a deletion or overwrite triggers the same `ask`
  decision as `Ask commands`. A regex is matched against the path relative to the repository root,
  with forward slashes (a folder also with a trailing `/`), case-insensitively on Windows.
  The guard asks before a Write that replaces such a file and before a command that removes,
  moves or writes one. This includes `rm`, `mv`, `cp`, `tee`, `git rm`, `Remove-Item`, `Copy-Item`,
  `Set-Content`, `Out-File` and `>` or `>>` redirects.
  A removal also asks when it takes a protected path with it: the
  repository root or a folder above it, and a folder an anchored rule's literal start lies inside
  (`rm -rf docs` for `^docs/agents/x$`); an unanchored rule is checked only against the path
  named. In a Codex patch, deletes, moves and overwrites count as whole-file writes. Edits in place pass.
- **Default:** none.
- **Discover:** `Never-remove paths` in `docs/agents/workspace.md`, anchored: `^\.env(\..*)?$`,
  `^private/$`.

## Git wrappers

- **Read by:** `scripts/guard.mjs`
- **Value:** `none`, or the command prefixes that run Git with the words after them, one per
  bullet with what the wrapper is (`` - `cst git` — runs Git with whatever follows. ``). The
  universal git rules (force-pushes, pushes to the project's `main`, branch and push deletes,
  discarding a dirty tree, `git rm` of a protected path) then read `<prefix> <arguments>` as
  `git <arguments>`, `-C` included. The prefix's words are matched literally, the first as a program
  name (`cst.exe` is `cst`), and the longest prefix wins, so list each form: a wrapper that runs Git
  both as `cst git <arguments>` and as `cst <arguments>` takes both bullets. Repository rules still
  match the command as written, so a rule for `^git push\b` does not catch `cst git push`.
- **Default:** none.
- **Discover:** the tool `AGENTS.md` or `docs/agents/` route source control through, and that
  tool's help for which of its commands pass their words to Git.
