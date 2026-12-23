# Human follow-up

Required human actions left by completed agent work follow the `## Procedure` in the installed
skills' `human-follow-up` definition (for example
`.agents/skills/end-session/settings/human-follow-up.md`), with the values below. The completing
agent owns the follow-up before it reports the work complete, including work finished without
`/open-pr` or `/end-session` (`AGENTS.md`, "Issue tracker"). Reconcile against both trackers: a
private follow-up may cite a public issue, never the reverse. Keep the companion's locator, its
issue and wiki links, and credential values out of public files, issues and PR bodies.

## Follow-up destination

The default (the companion's issues), with one consolidation: while the synthetic staff demo is
public at `https://demo.leasebook.io` (ADR-060), production and customer hosting are not publicly
deployed, so every production deployment-related action (authoring, provisioning, credentials,
first-deploy verification, restore drills, account rollout, telemetry and alerting) is appended to
the one private issue titled **Public distribution: deployment and operational readiness** and to
its wiki page, never a new issue, board item or page. That issue stays open until the maintainer
elects public distribution, and closes only on distribution with its deployment evidence; no merge
closes it.

## Follow-up label

`ready-for-human` (create it if absent), plus `operator` for an action that needs operator access.
`blocked-by-human` goes on a follow-up that other work waits on and on each engineering issue it
blocks; remove a conflicting `ready-for-agent` while blocked (`triage-labels.md`).

## Follow-up board

same as Board — `Track` and `Gate` from the action: operator work `B - operator` / `Operator`;
customer, legal and other external decisions `C - external` / `External`; an action that waits on
a trigger `Deferred trigger` / `Trigger-fired`, with the `deferred-trigger` label. `Priority` and
`Rank` are set too (`issue-tracker.md`, "Board fields"), and a follow-up that waits on another
issue or an outside party also carries `blocked` (`triage-labels.md`). `Status` is the board's own.

## Follow-up wiki

The private companion's wiki, index page `human-todo` linked from `Home`, push without asking:
`AGENTS.md` requires the procedure published before agent work is reported complete. Deployment
steps go only in its `Public-Distribution-Deployment` page. Verify a published page by cloning the
wiki repository fresh and reading the file: the web wiki takes no API token, so a request with a
`gh auth token` header answers 404 even for a page that exists.
