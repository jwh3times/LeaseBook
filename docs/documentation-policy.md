# Documentation Policy

- **Audience:** Contributors and maintainers
- **Status:** Living policy
- **Owner:** Maintainers
- **Last reviewed:** 2026-12-08

This policy keeps LeaseBook documentation public-safe, navigable, and maintainable. It applies to
Markdown, runbooks, diagrams, planning artifacts, and documentation embedded in source or automation.

## Classifications

| Classification     | Purpose                                                                                   | Location                                       | Maintenance rule                                                           |
| ------------------ | ----------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------- |
| Public living      | Current product, engineering, contributor, and operator guidance                          | Root or `docs/`                                | Update with the behavior it describes                                      |
| Public historical  | Accepted decisions and released history                                                   | `docs/adr/`, `CHANGELOG.md`                    | Preserve history; supersede or append instead of rewriting outcomes        |
| Private living     | Detailed plans, commercial scope, customer work, security findings, compliance workpapers | `private/`                                     | Ignored publicly; versioned separately; may inform public-safe projections |
| Private historical | Retrospectives, implementation plans, design-session artifacts                            | `private/planning/` or another private archive | Ignored publicly; versioned separately; not current behavior               |
| Generated          | Output derived from code or another canonical input                                       | Beside its consumer                            | Do not hand-edit; document the generation command                          |

Public documents must not contain pricing, customer identity, confidential strategy, active security
findings, private infrastructure values, real credentials, or internal analysis. A secret scanner does
not enforce this broader confidentiality boundary.

## Canonical Ownership

| Subject                                          | Canonical public document                        |
| ------------------------------------------------ | ------------------------------------------------ |
| Project overview and authoritative port map      | `README.md`                                      |
| Settled domain terminology                       | `CONTEXT.md`                                     |
| Supported product scope and non-goals            | `docs/product-scope.md`                          |
| Implemented module boundaries and system flow    | `docs/architecture.md`                           |
| Trust-accounting behavior and event workflows    | `docs/accounting.md`                             |
| Significant engineering decisions                | Accepted ADRs in `docs/adr/`                     |
| Development and verification commands            | `docs/runbooks/local-dev.md`                     |
| Error-contract diagnosis and correlation lookup  | `docs/runbooks/diagnostics.md`                   |
| Skill-facing repository configuration            | `docs/agents/`                                   |
| Read-path latency budget and measurements        | `docs/perf.md`                                   |
| Test coverage method and baseline figures        | `docs/testing/coverage.md`                       |
| End-to-end scenario catalogue and its checks     | `docs/testing/scenarios.md`                      |
| Mutation testing method and equivalent mutants   | `docs/testing/mutation.md`                       |
| Contribution requirements and Definition of Done | `CONTRIBUTING.md`                                |
| Released capabilities                            | `CHANGELOG.md`                                   |
| Broad future direction                           | `docs/ROADMAP.md`                                |
| Azure infrastructure operation                   | `infra/README.md` and `docs/runbooks/restore.md` |
| Data-handling and safeguards posture             | `docs/compliance/data-handling.md`               |
| Cross-agent repository rules                     | `AGENTS.md`                                      |

The code and executable configuration remain the runtime truth. When they disagree with a living
document, fix the drift in the same change. Accepted ADRs own the rationale for a decision; changing
one requires a superseding ADR or an explicit amendment consistent with the ADR policy.

Private plans govern unpublished sequencing, commercial decisions, and customer work. They do not
override the public engineering contract after code, tests, and accepted ADRs establish behavior.

## Duplication Rules

- Summaries may repeat stable orientation, but mutable tables, commands, state, and detailed rules
  belong in their canonical document.
- Link to a canonical section instead of copying it when readers can reasonably follow the link.
- README keeps a short quick start and the authoritative port map; the local-development runbook owns
  the complete command reference.
- `AGENTS.md` intentionally repeats the core commands and the invariants because coding agents
  require them in immediate context; everything else it needs sits behind a one-line pointer.
  `CLAUDE.md` is a tool-specific adapter that points to `AGENTS.md`.
- `AGENTS.md` has a byte cap (`agentsMdByteCap` in `scripts/check-docs-policy.mjs`, 25,000 bytes
  measured as LF, its shared blocks included), and `npm run docs:check` fails a file over it. Every
  agent request loads the whole file, and Codex silently truncates project instructions past
  32,768 bytes. Over the cap, move reference material behind a pointer; if the shared blocks are
  what grew, trim their text in `jwh3times/skills`.
- CONTRIBUTING may repeat verification commands as merge requirements, not as an operational command
  reference.
- ADRs and changelog entries may repeat enough context to remain intelligible historical records.

## Lifecycle Metadata

Living documents under `docs/` should declare these fields immediately after the title:

```markdown
- **Audience:** Who uses the document
- **Status:** The document's kind or state, such as Living policy or Draft
- **Owner:** Maintainers or the responsible team
- **Last reviewed:** YYYY-MM-DD
```

`Status` takes no fixed set of values. A document names its own kind or state, such as "Living
runbook", "Living configuration", "Implemented, non-live only" or "Historical architecture
baseline", and may add a short note, for example after a semicolon or a dash.
`scripts/check-docs-policy.mjs` checks only that a living document has the field, not its value.

ADRs retain their existing status/date format. Root community-health files use their conventional
formats and do not need this metadata block.

Review dates are evidence of a real content review, not a timestamp to update mechanically. A draft
must state what blocks acceptance. A historical document must identify the living document or ADR that
supersedes it.

The date records when a review was **recorded**, so it cannot predate the commit that records it —
writing the date down is itself an edit. Back-dating a review to the day it happened is therefore not
possible, and not the point: what the field asserts is "someone confirmed this was accurate, and here
is when they said so". `scripts/check-docs-policy.mjs` fails a living document that was committed after its
stated review date, which is what stops an edit from quietly outliving the last time anyone checked
the document was still true. A document whose date tracks something other than an engineering edit —
the compliance drafts wait on an external review, `blueprint.md` is a frozen baseline nobody refreshes
— is listed in that script's `reviewDateExempt` set with its reason.

The settings files the shared agent skills write without this metadata — `workspace.md`,
`issue-tracker.md`, `human-follow-up.md`, `docs.md`, `releases.md`, `open-pr.md` and `handoffs.md`
under `docs/agents/` — are configuration, not living documents: the skills append and edit their
settings without knowing this repository's metadata or review-date rule, so the script
(`skillSettings`) exempts them from both. They are still held to the authority-claim rule and listed
in the `Doc map`. The other `docs/agents/` files the skills read, such as `triage-labels.md`,
`merging.md` and `dependabot.md`, are kept as living documents instead: they carry the metadata and
are held to the metadata and review-date rules too.

## Link And Path Rules

- Public documentation must not link to `private/`, ignored artifacts, local absolute paths, or
  customer-controlled resources.
- Relative links are preferred for repository content; external links should point to authoritative
  sources.
- Moving or deleting a document requires a repository-wide reference sweep in the same change.
- Maintained public documents participate in link-check CI. Historical private artifacts do not.

## Automated Enforcement

Run the complete local gate from `web/`:

```bash
npm run docs:check
```

The command checks Prettier formatting, Markdown structure, spelling, lifecycle metadata, copied
mutable commands, obsolete authority claims, ADR index consistency and the `AGENTS.md` byte cap
(`scripts/check-docs-policy.mjs`), then local and private-link boundaries and that every document
has an entry in the `Doc map` of `docs/agents/docs.md`, which the `docs-updater` skill audits from
(`scripts/check-docs.mjs`, shared with the other repositories that install these skills).
The ordinary CI web job runs the same command on every pull request. The separate Lychee workflow
checks external links and anchors on documentation changes and in a weekly sweep, which can also be
run by hand. A few URLs are checked by the sweep only: external pages that intermittently stall on
or refuse CI runners. The workflow file lists them and why. Release links need no exclusion: no
branch writes them, and the stamp commit that adds them arrives with their tag (ADR-058). A page that a bot challenge goes on refusing can be excluded on
every run instead by listing it in `scripts/challenged-links.mjs`, and the sweep then fails once
lychee stops being refused or the page has gone.

Project-specific spelling belongs in `cspell.json`; add stable domain terms, product names, or fixture
names, not accidental misspellings or arbitrary code identifiers. Markdownlint is a structural check;
Prettier remains the formatter.

## Change Checklist

When behavior changes, update only the owning document and affected summaries:

1. Identify the canonical owner from the table above.
2. Update that document with the code or configuration change.
3. Check README, AGENTS, CLAUDE, and the docs index only when their summaries or navigation drift.
4. Add or supersede an ADR when the decision policy requires it.
5. Run `npm run docs:check` from `web/` before opening the PR.
