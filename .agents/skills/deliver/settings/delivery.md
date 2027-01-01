<!-- Generated from settings/delivery.md in jwh3times/skills by scripts/build-settings.mjs; edit it there. -->
# Topic: delivery

`docs/agents/delivery.md` — the paths a **delivery run** (the `deliver` skill) leaves for the
maintainer. A run merges its own pull requests with nobody there to review them, so a pull request
that changes one of these paths is **held**: finished, green and left open. Each setting below is a
`##` heading in that file; other headings and prose outside them are ignored.

**Writing this file opts the repository in.** Without both lists on `main` a run refuses to start,
and nothing fills them in: propose them with the evidence, and write only what the user confirms.
`none` is an answer, and has to be written down like any other. The merging `Guide`
(`docs/agents/merging.md`, unless its `## Guide` names another file) must allow runs too, by holding
this sentence exactly, on its own in any paragraph or bullet:

```text
A delivery run's grant covers the pull requests it opens.
```

Write the sentence as prose. The script ignores comments, fenced code and blocks indented by
four or more spaces (a tab counts as four). When a list item starts with a heading such as
`10. # Example`, count those spaces from the column of the `#`. Prose aligned with the `#`
can grant a run. An example indented four spaces further cannot.
Where the guide lets a merge happen only when the user asks for it or names the pull request, put the
sentence right after that rule, so the two do not contradict each other.

Each value is `none` or a bulleted list, one path per bullet. Start every bullet at the left margin.

```markdown
- `<regex>` — <reason>, continued on indented lines when long.
```

A bullet may start with `*`, and its dash may be an em dash, an en dash or a hyphen. The regex is
JavaScript's, holds no backtick, and is matched against the path from the repository root, with
forward slashes and in either case: `^src/pages/` is that folder, `(^|/)wrangler\.jsonc$` that file
anywhere. A malformed bullet or regex refuses the run and is quoted, as is an indented bullet, or an
indented line that starts with a pattern and its dash, either of which could otherwise pass for the
end of the reason above it.

What decides is the files a pull request really changes, a renamed file's old path included; a
ticket's text only forecasts a hold. A link or a submodule put in a held folder's place counts as
changing that folder. A pull request whose files GitHub does not list in full (it
stops at 3000) is held too.

**A run's own limits are held in every repository**, whatever the lists say, and are never lifted:
this file; `scripts/guard.mjs` and `docs/agents/guard.md`; the files that register hooks
(`.claude/settings.json`, `.claude/settings.local.json`, `.codex/hooks.json`, `.codex/config.toml`);
the `deliver` and `land` skills, in any `skills/` folder; and `docs/agents/merging.md`, with the
`Guide` when that is another file. So is a link or a submodule named `.agents`, `.claude`, `.codex` or
`skills`. They need no entry here.

A run reads both lists once, from `main`, when it starts. A change to them that lands during the run,
the run's own merges included, counts from the next one.

## Held paths

- **Read by:** deliver
- **Value:** `none`, or the paths whose pull requests wait for the maintainer unless they lift the
  hold for one run, each with what they want to look at. `plan` asks about each one a ticket is
  likely to touch, and the answer lasts for that run only.
- **Discover:** what the maintainer reviews by eye or by hand: user-interface folders, public copy,
  prices and legal text, and the checks the merging `Guide` or the PR template asks a person to
  make.

## Always held paths

- **Read by:** deliver
- **Value:** `none`, or the paths that are held in every run, each with what a wrong merge would
  do. Asking to lift one changes nothing. **Database migrations belong here**, and not under
  `Held paths`: a merge that migrates a production database cannot be undone by reverting it. So
  does anything else a revert does not undo. A path in both lists is always held.
- **Discover:** the migrations folder of each database (`supabase/migrations/`, `db/migrations/`,
  `drizzle/`, `prisma/migrations/`, Entity Framework's `Migrations/`), whether or not a workflow
  shows that merging runs them; and the configuration of production services, secrets and access.
