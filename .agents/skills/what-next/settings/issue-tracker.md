<!-- Generated from settings/issue-tracker.md in jwh3times/skills by scripts/build-settings.mjs; edit it there. -->
# Topic: issue-tracker

`docs/agents/issue-tracker.md` — where work is tracked. The file usually exists already (from the
`mattpocock/skills` setup flow) with its own sections, which `/triage`, `/to-tickets` and
`/wayfinder` read; these settings are added beside them. Labels are the `triage-labels` topic.

## Public repository

- **Read by:** ci-triage, deliver, dependabot, end-session, land, open-pr, records-audit, what-next
- **Value:** `owner/name` exactly as GitHub spells it (casing can differ from the directory name).
- **Discover:** `gh repo view --json nameWithOwner -q .nameWithOwner`.

## Private issue repository

- **Read by:** end-session, land, records-audit, open-pr, what-next
- **Value:** `none`, a literal `owner/name`, or a `discover:` value — the repository that holds
  issues too sensitive for the public tracker.
- **Default:** the `Private companion`'s repository; `none` without a companion.
- **Discover:** the companion's remote (`git -C private remote get-url origin`) and what
  `AGENTS.md` and existing skills say about private issues. A repository that keeps the name out of
  its public files uses `discover:`.

## Board

- **Read by:** end-session, land, records-audit, open-pr, what-next
- **Value:** `none`, or the GitHub project as `<owner> <number>` (the arguments `gh project` takes),
  or a `discover:` value.
- **Discover:** `gh project list --owner <owner>`, matched to the repository by title, and links to
  `github.com/users/<owner>/projects/<n>` in the repository's docs and skills.

## Board fields

- **Read by:** end-session, land, open-pr, records-audit, what-next
- **Value:** bulleted list, one per field the skills set: field name, its options, and when each
  applies (e.g. `Status: Todo / In Progress / Blocked / Parked / Done`; `Blocked by: <reason>` set
  with `Blocked`). Say which values park or defer an issue: `what-next` counts those as parked. A
  priority or rank field only orders work, whatever its options are named (`P3 - parked`), unless
  its entry here says a value parks. Field and option IDs are looked up at run time, never written
  here. A board may have a date field, `Due` (a `DATE` field; another name is listed here as the
  deadline field): set it only when the action has a real deadline (an expiry, a renewal, an
  offer's end, a date someone else set), never an aspirational one, and leave it empty otherwise.
  `what-next` ranks overdue items first, and `board.mjs audit` and `records-audit` report what is
  overdue or due within a week.
- **Discover:** `gh project field-list <number> --owner <owner> --format json`, and existing
  skills and docs for how each field is used. A deadline written only in an issue's title or body
  belongs in `Due` once the board has the field. When a priority or rank option's name sounds like
  a state (`P3 - parked`), ask whether it parks the issue or only ranks it.

## Priority order

- **Read by:** what-next
- **Value:** how the `Board` ranks open work, highest first, as an ordered list of keys; a later
  key breaks the earlier one's ties. A key is a single-select field with its options in rank order
  (`Priority`: `P0` / `P1` / `P2` / `P3`), a number field and its direction (`Rank`, lowest first),
  or `board order`, the board's manual order from the top (e.g. `Priority`, then `board order`).
  `none` when nothing ranks the work.
- **Default:** `none` with `Board: none`.
- **Discover:** the `Board fields` setting, for a field it calls a priority, rank, order or stage,
  and any rule there that the board's manual order follows. A field the board's workflows set on
  their own (`Status`) is not a rank, nor is one that says why work waits (`Gate`).

## New work

- **Read by:** end-session, open-pr, records-audit
- **Value:** how work found during a session, and not yet committed to, is recorded: `issue` (an
  issue, labelled and added to the `Board`) or `draft item` (a draft item on the `Board`, which
  becomes an issue only when the work is committed to, by the rule the repository records).
- **Default:** `issue`
- **Discover:** `AGENTS.md`, the ADRs and this file's own sections, for a rule that keeps
  uncommitted work as board drafts. Write the heading only for `draft item`.

## Security findings

- **Read by:** docs-updater, end-session, open-pr, what-next
- **Value:** where a security finding is recorded before its fix ships, and what may point at it.
  Never a public issue.
- **Default:** a draft repository security advisory on the `Public repository`. A board item or a
  private follow-up issue may carry only a sanitized reference to it; no public issue, PR, commit,
  wiki page or memory body holds its detail before the fix ships, and drafting it never authorizes
  publishing it.
- **Discover:** `SECURITY.md`, `AGENTS.md`, and existing skills' security sections. Write the
  heading only for a rule the default lacks, such as where an accepted risk is recorded.

## Procedure

### Filing drift

Run this for the drift a scoped `docs-updater` run reports in a file outside its scope's diff:
`open-pr` for its docs refresh, before the PR opens, and `end-session` for each of its runs. A
scoped `docs-updater` run on its own only reports. A line in a report or a PR body is not a record.

1. **Select.** Take only the drift in a file outside the scope's diff. Drift in an `owner-only`
   document is a human action: run the `## Procedure` in `human-follow-up.md` for it instead.
   Any other drift (a claim the code alone cannot settle, a `frozen` copy) stays in the report.
   An item that describes a security weakness follows `Security findings`, never this procedure.
2. **Route.** Drift in a public document goes to the `Public repository`. Drift in a companion
   document goes only to the `Private issue repository`, always as an issue, never a `Board`
   draft, and only after the visibility check in step 3 of the `## Procedure` in
   `human-follow-up.md` passes. With none, or one that is not private, report the companion drift
   and file nothing: it never goes to a public tracker or board.
3. **Reconcile.** Search the destination's issues, closed ones too, for the same file and claim
   (`gh issue list -R <repository> --state all --search "<file> in:body"`), and with
   `New work: draft item` the `Board`'s drafts too. Comment the items onto a matching open issue,
   or add them to a matching draft, instead of opening another, and link a matching closed issue
   as context. A re-run finds the record its earlier run made, so it adds only what is new.
4. **Record.** What step 3 left becomes one record per destination for the run. Public drift
   follows `New work`; companion drift is always an issue:
   - **`issue`:** created with `-R <repository>` and `--body-file`, labelled `documentation` and
     `ready-for-agent` (each created first if the repository lacks it), then added to the `Board`
     with its `Board fields` set, by the `board.mjs file` command that step 4 of the
     `## Procedure` in `human-follow-up.md` gives, which needs the `gh` token's `project` scope.
   - **`draft item`:** a `Board` draft (`gh project item-create --format json`, whose `id` is the
     item's), its fields set with `board.mjs set --board "<board>" --item-id <id> --set ...`.

   The body names what found the drift (the branch, and its PR once one exists, or the session),
   then `## What's wrong`, one line per item naming the file, the claim and the source that
   contradicts it; `## What's needed`, the edit each line asks for; and `## Done when`, each claim
   matching its source and the docs checks passing. Write it to a temporary file. With its two
   labels, those three headings make the record ready as filed: **The gate** in `dev-flow.md`
   defines a Filing drift record by them, so keep all three, or change the gate with them.
5. **Report.** Return each issue or draft filed or added to, by number, and what was left unfiled
   and why. A caller that names one in a PR body writes "filed #n" or "added to #n", never with a
   closing keyword (`Closes`, `Fixes`, `Resolves`): that would close the drift issue when the PR
   merges.
