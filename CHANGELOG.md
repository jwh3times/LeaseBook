# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). LeaseBook is pre-release;
every merge to `main` is tagged automatically from `VERSION` in `v<major>.<minor>.<build>` format,
with the third component auto-incremented per major/minor line. For a major or minor bump, `x.y.0`
is a valid first release when that line has no existing tag.

**Stamp-on-tag policy (ADR-058):** every release gets its own dated section, but branches never
edit this file. Each writes its entries to `changelog.d/`, and after the merge the Version workflow
stamps them into the section for the version that merge mints; a merge with none, Dependabot's
included, gets a section from its PR title. `[Unreleased]` stays empty. Up to 0.27.0, sections were
cut only at a deliberate major/minor bump, and the build tags in between (`v0.27.1` and the like)
have no section of their own: their changes are in the next section.

## [Unreleased]

No unreleased changes.

## [0.52.39] - 2027-01-02

### Added

- Operators can check that everything is in place before the public website first moves to its own
  hosting. The new `npm run site:preflight` command compares a saved baseline with fresh
  observations of routing, certificates, DNS, mail and the demo. It refuses the switch and names
  each record that is missing, changed or unsafe, without showing recorded values. It works offline,
  changes nothing and does not replace the owner's approval.
- The website package rehearsal now covers the switch itself. It confirms that only approved staff
  bookmarks are redirected from the website's two addresses, that every other link tested stops
  there, and that a switch that is then undone leaves the stand-in demo unchanged.

## [0.52.38] - 2027-01-01

### Security

- Pin `semver` to 7.8.6 in the API client generator, whose parent package holds back an older
  release with a moderate-severity denial-of-service advisory. It is a development-only package and
  does not ship in the application.

## [0.52.37] - 2027-01-01

### Security

- Pin two development-only npm packages to patched releases that their parent packages hold back:
  `ws` to 8.23.4 under `miniflare`, and `js-yaml` to 4.3.3 in the API client generator. Both fix
  high-severity denial-of-service advisories. Neither package ships in the application.

## [0.52.36] - 2027-01-01

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#1033)

## [0.52.35] - 2027-01-01

### Changed

- build(deps): Bump the `npm-minor-and-patch` group across 1 directory with 5 updates (#1036)

## [0.52.34] - 2027-01-01

### Fixed

- The period picker on an owner statement stays open when a year or a basis is chosen, so a month can
  be chosen next. It used to close whenever that period's statement was not already loaded. While the
  statement loads, the page shows none of the previous period's figures, and **PDF** and
  **Export CSV** are unavailable (#1037).
- When an owner statement cannot be loaded, the period picker stays on the page, so another period can
  be chosen.
- An owner statement already queued for delivery is not offered for delivery again when staff look at
  another period and come back. The message no longer appears on a period it does not belong to.
- A statement export that fails after another period is chosen says which period it was for.
- The period picker offers the new year in a browser tab left open since the old one.

## [0.52.33] - 2026-12-29

### Changed

- build(deps): Bump the `dotnet-minor-and-patch` group with 1 update (#1031)

## [0.52.32] - 2026-12-29

### Changed

- build(deps): Bump `@fontsource/plus-jakarta-sans` from `5.3.1` to `6.0.0` in `/web` (#1030)

## [0.52.31] - 2026-12-29

### Changed

- build(deps): Bump the `npm-minor-and-patch` group across 1 directory with 2 updates (#1029)

## [0.52.30] - 2026-12-29

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#1028)

## [0.52.29] - 2026-12-29

### Added

- Reviewers can verify and unpack the exact website files and Worker modules that passed the
  offline tests. Packages expire for new releases after 30 days. A separately saved deployment
  copy keeps the files and their public settings available for recovery.

## [0.52.28] - 2026-12-29

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#1027)

## [0.52.27] - 2026-12-28

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#1026)

## [0.52.26] - 2026-12-28

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#1025)

## [0.52.25] - 2026-12-28

### Changed

- build(deps): Bump the `npm-minor-and-patch` group in `/web` with 3 updates (#1024)

## [0.52.24] - 2026-12-28

### Changed

- build(deps): Bump `dotnet/sdk` from `5545bf4` to `20ea3ff` (#1023)

## [0.52.23] - 2026-12-28

### Changed

- build(deps): Bump `dotnet/aspnet` from `e83845d` to `482bca7` (#1022)

## [0.52.22] - 2026-12-28

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#1019)

## [0.52.21] - 2026-12-27

### Fixed

- Visitors requesting a walkthrough by email now see what to leave out, how long inquiries are
  kept and how to request deletion beside the email address. Only the enabled form mentions
  Cloudflare Turnstile.

## [0.52.20] - 2026-12-27

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#1017)

## [0.52.19] - 2026-12-27

### Fixed

- `Migrations apply to a blank DB` no longer goes red at random when Amazon's public registry refuses
  its test image: the replay test pulls the same Supabase image, at the same digest, from GHCR. The
  merge guide drops the matching known red (#1015).

## [0.52.18] - 2026-12-26

### Changed

- The merge guide covers a red `Migrations apply to a blank DB` caused by a registry refusing its
  test image, and the Dependabot review facts say the public demo is deployed.

## [0.52.17] - 2026-12-25

### Changed

- build(deps): Bump `dotnet/sdk` from `75e4e16` to `5545bf4` (#1008)

## [0.52.16] - 2026-12-25

### Changed

- build(deps): Bump the `npm-minor-and-patch` group across 1 directory with 4 updates (#1014)

## [0.52.15] - 2026-12-25

### Changed

- ci(deps): Bump `azure/login` from `3.1.0` to `3.1.1` in the actions-minor-and-patch group across 1 directory (#1009)

## [0.52.14] - 2026-12-25

### Changed

- build(deps): Bump `dotnet/aspnet` from `48d9985` to `e83845d` (#1007)

## [0.52.13] - 2026-12-24

### Added

- A failed production release returns to the previous release by itself, but only when the fault is
  in the app, the books are clean and the rehearsal proved the return safe. The release still counts
  as failed, and the migration stays applied. Any doubt leaves the decision to an operator.
- Production stops for every organization when a release check confirms a broken trust invariant or
  a private endpoint that answers a visitor. It stays stopped until an operator authorizes resuming
  and the books pass a fresh check.
- The production rehearsal now makes the candidate fail in five ways and confirms that production
  returns to the previous release or stops, as each one requires.

### Changed

- The production workflow, still switched off, checks the serving release and its books before it
  migrates, so starting a release can stop production over an existing breach.
- `check-invariants` exits with code 3 when it finds a violation. Any other failure code means
  the check did not finish.

## [0.52.12] - 2026-12-23

### Added

- A production release can be rehearsed before anyone approves it. The rehearsal replaces the
  serving release with the exact candidate on a disposable network, and stops if the migration
  loses records or changes posted history, if the serving release stops working on the new schema,
  or if a check fails or writes to the books. Other changes to existing data are listed for the
  approver.

### Changed

- The production workflow, still switched off, promotes a tested pair by digest instead of building
  during deployment. Every release needs its own approval, and counts as successful only after
  read-only checks and an invariant sweep.

## [0.52.11] - 2026-12-23

### Changed

- build(deps): Bump the `dotnet-minor-and-patch` group with 1 update (#1001)

## [0.52.10] - 2026-12-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#1002)

## [0.52.9] - 2026-12-22

### Changed

- build(deps): Bump the `npm-minor-and-patch` group in `/web` with 5 updates (#998)

## [0.52.8] - 2026-12-22

### Changed

- ci(deps): Bump `actions/create-github-app-token` from `3.4.0` to `3.5.0` in the actions-minor-and-patch group across 1 directory (#997)

## [0.52.7] - 2026-12-22

### Added

- CI can rehearse a verified release on an isolated Docker network before any hosted rollout.
  The optional check stops if the migration or a synthetic user journey fails and records
  which step failed.

## [0.52.6] - 2026-12-21

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#992)

## [0.52.5] - 2026-12-21

### Fixed

- Buttons regain full contrast as soon as they become available, including **Print check** after a refund.

## [0.52.4] - 2026-12-21

### Changed

- build(deps): Bump the `npm-minor-and-patch` group in `/web` with 10 updates (#991)

## [0.52.3] - 2026-12-21

### Changed

- build(deps): Bump `dotnet/aspnet` from `a84a78a` to `48d9985` (#990)

## [0.52.2] - 2026-12-21

### Changed

- build(deps): Bump `dotnet/sdk` from `1c547a3` to `75e4e16` (#989)

## [0.52.1] - 2026-12-21

### Changed

- CI now rejects dormant customer environment plans that share resources across targets, grant
  excessive access or weaken production availability. Both environments remain disabled.

## [0.52.0] - 2026-12-20

### Added

- Operators can enable private image publication on main. CI records the runtime and migrator
  digests together only after both images pass source, certificate and vulnerability checks
  on a fresh runner. Publication leaves deployments disabled.

### Fixed

- The runtime and migrator can now read the bundled database certificate as their default
  non-root users.

## [0.51.1] - 2026-12-20

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#986)

## [0.51.0] - 2026-12-20

### Changed

- Demo releases move from the `staging` GitHub environment to `demo`. Operators must configure
  the dedicated release identity and enable deployment before the next rollout. Each retry
  requires a fresh dispatch from main and a new approval.
- Production deployments now require explicit enablement and a manual dispatch from main.
  Customer staging remains disabled and has no deployment job.

## [0.50.2] - 2026-12-20

### Changed

- build(deps): Bump `Stripe.net` from `53.2.1` to `53.3.0` (#977)

## [0.50.1] - 2026-12-20

### Security

- Updated `cross-spawn` to 7.1.1 in the OpenAPI client generator to prevent command injection
  on Windows. The generated client is unchanged.

## [0.50.0] - 2026-12-20

### Added

- The website redirects visitors from www to the main site and sends recognized staff bookmarks
  to demo sign-in. Account links, individual records and URLs with queries return 404 to keep
  sensitive information from crossing sites.

## [0.49.0] - 2026-12-19

### Added

- When walkthrough requests are enabled, visitors receive an email with their reference and can
  reply directly to the team. If the receipt fails, the original request stays in the delivery
  queue until it reaches the team or expires.
- The website retries temporary mail failures and alerts operators so they can recover undelivered
  requests before the queue removes them after seven days.

## [0.48.0] - 2026-12-18

### Added

- When enabled, visitors can request a personal walkthrough without an account. They receive a
  reference after the request is queued. If confirmation fails, they can retry without retyping
  their details or contact LeaseBook by email. The static preview keeps requests closed.

## [0.47.0] - 2026-12-18

### Added

- Property managers can explore seven guided tours in a standalone website preview without a
  sign-in. The tours use sample records and remain available when the customer application is offline.

## [0.46.6] - 2026-12-18

### Changed

- build(deps): Bump the `dotnet-minor-and-patch` group with 1 update (#976)

## [0.46.5] - 2026-12-18

### Changed

- build(deps): Bump the `npm-minor-and-patch` group across 1 directory with 6 updates (#975)

## [0.46.4] - 2026-12-18

### Changed

- build(deps): Bump `dotnet/aspnet` from `70aed27` to `a84a78a` (#972)

## [0.46.3] - 2026-12-18

### Changed

- build(deps): Bump `dotnet/sdk` from `8e275ae` to `1c547a3` (#971)

## [0.46.2] - 2026-12-18

### Changed

- The local demo rehearsal now checks fresh MFA sign-in on a separate hostname and verifies
  that the same books and stored statement survive a failed cutover and rollback. Operators can
  also check who can read an issued statement with the read-only database probe.

## [0.46.1] - 2026-12-18

### Security

- Sign-in sessions and pending MFA challenges now work only on the hostname where sign-in began.
  After the update, sign in again once on each hostname you use.

## [0.46.0] - 2026-12-16

### Changed

- Staging now deploys two private images directly by digest after one approval. Operators must
  configure the staging environment, grant both workloads read access to the registry pull
  secret and supply `registryUsername` before rollout. The first run defaults to build only.

## [0.45.5] - 2026-12-16

### Changed

- build(deps): Bump `jsdom` from `31.2.0` to `31.3.0` in `/web` in the npm-minor-and-patch group (#968)

## [0.45.4] - 2026-12-16

### Fixed

- The runtime and migrator images now include the Supabase root certificate. Demo operators can
  verify the PostgreSQL server by setting `Root Certificate=/app/certs/supabase-root-2021.crt`
  alongside `SSL Mode=VerifyFull` in both connections.

## [0.45.3] - 2026-12-15

### Fixed

- Documentation reviews now include the accounting guide when a change affects which user or
  system process is credited with a journal entry or audit row.

## [0.45.2] - 2026-12-15

### Changed

- build(deps): Bump `dotnet/aspnet` from `db6fcdd` to `70aed27` (#959)

## [0.45.1] - 2026-12-15

### Changed

- build(deps): Bump `dotnet/sdk` from `90e7fd8` to `8e275ae` (#958)

## [0.45.0] - 2026-12-15

### Added

- Operators can use `provision-demo` to create the hosted demo with their own administrator
  credentials. The command verifies the database target and rolls back the organization, account
  and synthetic books if accounting checks fail. Repeat runs verify the existing installation.

### Security

- The local demo seeder refuses to add development credentials to a provisioned hosted demo.

## [0.44.0] - 2026-12-15

### Added

- The hosted demo can keep issued owner statement PDFs in Azure Blob Storage across restarts and
  scale-to-zero. The app can read and create statements without permission to overwrite or delete them.

## [0.43.64] - 2026-12-15

### Added

- Operators can prepare a new Supabase PostgreSQL 17 project for the hosted demo and verify
  database permissions after migration. The checks flag unexpected write access, missing
  organization and persona safeguards, and changes to append-only journal permissions.

## [0.43.63] - 2026-12-15

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#961)

## [0.43.62] - 2026-12-15

### Added

- Operators can prepare a restricted hosted demo that scales to zero when idle. The Bicep templates
  let them run the first migration before creating the app and give each workload access to its own
  database credential.

## [0.43.61] - 2026-12-15

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#956)

## [0.43.60] - 2026-12-15

### Added

- Add a gated release workflow for the hosted demo. Maintainers can review images built from a
  successful CI run and update a restricted Container App only after its migration succeeds.

## [0.43.59] - 2026-12-14

### Changed

- build(deps): Bump the `dotnet-minor-and-patch` group with 1 update (#954)

## [0.43.58] - 2026-12-14

### Changed

- build(deps): Bump `dotnet/sdk` from `aff8e56` to `90e7fd8` (#953)

## [0.43.57] - 2026-12-14

### Changed

- build(deps): Bump `dotnet/aspnet` from `e4f02c0` to `db6fcdd` (#952)

## [0.43.56] - 2026-12-14

### Changed

- build(deps): Bump the `npm-minor-and-patch` group across 1 directory with 6 updates (#950)

## [0.43.55] - 2026-12-14

### Changed

- build(deps): Bump `dpage/pgadmin4` from `9.19` to `9.20` in the compose-minor-and-patch group across 1 directory (#949)

## [0.43.54] - 2026-12-14

### Changed

- The merging guide now records a `Secret scan` red caused by a GitHub API outage, which a single
  re-run clears. It also records that GitHub refuses to re-run a failed job while the rest of its
  run is still going, so the land script can't wait out a red run; `gh run watch` does.

## [0.43.53] - 2026-12-14

### Changed

- CI keeps the two Noto Sans CJK PDF fonts (about 33 MB) between runs in the GitHub Actions cache,
  so a job that sets up .NET no longer downloads them from `raw.githubusercontent.com` on every run.
  Changing a font's pin downloads it once again, and the build still checks every cached copy
  against its pinned hash. The Docker image builds, including the container smoke, and the deploy
  workflows still download them, so an outage there still fails those (#883).

## [0.43.52] - 2026-12-13

### Changed

- The docs spell check now covers changelog fragments in `changelog.d/`, so a word cspell does not
  know fails on the pull request that writes it, not later on `main` once the release stamp moves the
  entry into `CHANGELOG.md`, where no CI runs.

## [0.43.51] - 2026-12-13

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#945)

## [0.43.50] - 2026-12-13

### Security

- The release App's private key, `RELEASE_APP_PRIVATE_KEY`, is now an environment secret of the
  `release` environment, whose deployment-branch policy admits only `main`, instead of a
  repository secret that a workflow on any branch could read. The `Version` job declares
  `environment: release` to read it; the workflow header and `docs/agents/releases.md` say where
  the key lives and why.

## [0.43.49] - 2026-12-13

### Fixed

- Names and memos in Arabic, Hebrew, Chinese, Japanese and Korean now print at full size on a
  refund check, on pre-printed and blank stock. Each check field shrinks its text to fit its box by
  line height, and the fallback fonts declare taller lines than Lato, so Arabic printed at 7.6 pt in
  the 11 pt payee line and 6.6 pt in the memo, and Hebrew and CJK shrank in the memo. A field whose
  text needs a fallback font now takes Lato's line height. Text too long for its box still shrinks,
  and a check with only Latin text prints exactly as before. Arabic marks below the letters (kasra,
  hamza below) can hang up to about 2 pt below a field, touching the rule under a blank-stock field
  but clear of the next field and the MICR clear band (#882).

## [0.43.48] - 2026-12-13

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#944)

## [0.43.47] - 2026-12-11

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#942)

## [0.43.46] - 2026-12-11

### Added

- The merging guide now lists a NuGet advisory published after a pull request's checks ran as a
  known CI red: restore fails with `NU1901` to `NU1904` on any pull request, `.NET` code or not,
  because warnings are errors. The remedy is to land the bump that moves the package to its patched
  version first, then update the other open pull requests. A re-run or a green restore beside a red
  one proves nothing, since on #938 jobs restoring in the same minute disagreed about the advisory
  (#939).
- The Dependabot guide's note on warnings-as-errors now names the NuGet audit warnings and points
  to that entry.

## [0.43.45] - 2026-12-11

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#941)

## [0.43.44] - 2026-12-11

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#933)

## [0.43.43] - 2026-12-11

### Changed

- build(deps): Bump the `npm-minor-and-patch` group in `/web` with 5 updates (#940)

## [0.43.42] - 2026-12-11

### Changed

- build(deps): Bump the `npm-minor-and-patch` group across 1 directory with 4 updates (#938)

## [0.43.41] - 2026-12-11

### Changed

- build(deps): Bump `dotnet/aspnet` from `446dbac` to `e4f02c0` (#935)

## [0.43.40] - 2026-12-11

### Changed

- build(deps): Bump `dotnet/sdk` from `cf3f65c` to `aff8e56` (#934)

## [0.43.39] - 2026-12-11

### Changed

- build(deps): Bump the `dotnet-minor-and-patch` group with 9 updates (#937)

## [0.43.38] - 2026-12-08

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#930)

## [0.43.37] - 2026-12-08

### Fixed

- The comment on the `Stripe.net` pin in `Directory.Packages.props` no longer names a package or
  API version that goes stale on each patch release: it says the package pins the API version the
  Stripe sandbox adapter sends, which must match the probe's recorded version, and where the runbook
  says how to raise it (#927).
- The triage-label guide now lists the `documentation` label and points at the gate for what it
  means: it marks a Filing drift record, which is ready as filed once it also carries
  `ready-for-agent`.

## [0.43.36] - 2026-12-08

### Fixed

- The docs spell check no longer loses track of code after a lone backtick inside a fenced block,
  such as a PowerShell line continuation. Before, the rest of the file had its code spell-checked
  and its prose skipped, so a typo there passed. Fences of backticks or tildes, nested fences,
  double-backtick spans and spans that wrap a line are now all kept out of the check, and
  `pgadmin` and `dpage` are no longer needed in its word list (#926).

## [0.43.35] - 2026-12-08

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#929)

## [0.43.34] - 2026-12-08

### Added

- The dotnet-api agent guidance now warns that outside `scope.RunAsync`, a test's `OrgScope` context
  silently reaches no org-scoped rows, so an `ExecuteUpdateAsync` there updates nothing without an
  error, and names the two ways to write that work (#925).

### Fixed

- The dotnet-api agent guidance's integration-test sample now uses the real `OrgScope` API and
  Shouldly, and its `ApiFactory` note names both contexts the factory re-points.

## [0.43.33] - 2026-12-08

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#924)

## [0.43.32] - 2026-12-08

### Changed

- build(deps): Bump `Stripe.net` from `53.2.0` to `53.2.1` (#923)

## [0.43.31] - 2026-12-08

### Changed

- build(deps): Bump `msw` from `3.0.8` to `3.0.9` in `/web` in the npm-minor-and-patch group (#922)

## [0.43.30] - 2026-12-08

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#919)

## [0.43.29] - 2026-12-08

### Fixed

- The documentation policy's lifecycle metadata template no longer reads as a closed list of `Status`
  values: it now says a document names its own kind or state, such as "Living runbook", may add a
  short note, and is checked only for having the field.

## [0.43.28] - 2026-12-08

### Fixed

- The documentation policy no longer reads as if its seven named `docs/agents/` settings files were every file the shared skills read. It now names them as the settings files the skills write without lifecycle metadata, which `skillSettings` in `scripts/check-docs-policy.mjs` exempts from the metadata and review-date rules, and says the other files the skills read, such as `triage-labels.md` and `merging.md`, are living documents held to both (#896).

## [0.43.27] - 2026-12-08

### Fixed

- The local-dev runbook, the `docker-compose.yml` header and the `scripts/dev.ps1` and `scripts/dev.sh` help no longer say `up` starts Postgres only: pgAdmin has no Compose profile, so `./scripts/dev.ps1 up` and `docker compose up -d` start it too, and `--profile full` adds the migrator, seed and app. The runbook's services table now lists `pgadmin` (#888).
- The architecture map's note on bank names now matches the code: Accounting's bank balances and the `pm_fees_insufficient` void refusal read each bank's name from Directory through `IBankAccountNames`, and fall back to the chart of accounts' provisioned name only when Directory returns none (#888).

## [0.43.26] - 2026-12-07

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#914)

## [0.43.25] - 2026-12-07

### Changed

- build(deps): Bump the `dotnet-minor-and-patch` group with 3 updates (#917)

## [0.43.24] - 2026-12-07

### Changed

- build(deps): Bump the `npm-minor-and-patch` group in `/web` with 7 updates (#916)

## [0.43.23] - 2026-12-07

### Changed

- ci(deps): Bump `actions/setup-node` from `7.1.0` to `7.2.0` in the actions-minor-and-patch group (#915)

## [0.43.22] - 2026-12-04

### Changed

- build(deps): Bump the `dotnet-minor-and-patch` group with 1 update (#913)

## [0.43.21] - 2026-12-04

### Changed

- build(deps): Bump the `npm-minor-and-patch` group in `/web` with 2 updates (#912)

## [0.43.20] - 2026-12-03

### Changed

- The local Vite dev server (`5373`) now runs with `strictPort`, and `npm run preview` is pinned to `4373` with `strictPort`: a port another local project already holds is an error at start instead of a silent move to the next free port, which Playwright's `baseURL` and the README Port map would not follow. The README Port map lists the preview port and the Stripe sandbox probe listener (`4242`), and describes LeaseBook's ports as its slot in a shared local allocation, with new local ports taken from the block `41200`–`41299`.

## [0.43.19] - 2026-12-03

### Changed

- build(deps): Bump `@tanstack/react-virtual` from `3.14.28` to `3.14.30` in `/web` in the npm-minor-and-patch group (#910)

## [0.43.18] - 2026-12-03

### Changed

- build(deps): Bump `dotnet/sdk` from `046c6df` to `cf3f65c` (#909)

## [0.43.17] - 2026-12-03

### Changed

- build(deps): Bump `dotnet/aspnet` from `8f53668` to `446dbac` (#908)

## [0.43.16] - 2026-12-02

### Changed

- build(deps): Bump `dotnet/sdk` from `8c6edfb` to `046c6df` (#907)

## [0.43.15] - 2026-12-02

### Changed

- build(deps): Bump `dotnet/aspnet` from `aac50ce` to `8f53668` (#906)

## [0.43.14] - 2026-12-02

### Changed

- `docs/agents/local-runs.md` no longer says that every red Windows result in the open-pr fast
  checks is the branch's. On a plain Windows checkout it still is. Under an agent harness's
  managed sandbox, rerun the failing check on the same checkout outside the sandbox first: two
  Playwright-driven script tests failed inside one and passed outside it.

## [0.43.13] - 2026-12-01

### Changed

- `docs/accounting.md` now says that a run's own page shows the issued-statement notice, checked
  against the entries that run wrote, whenever the run posted anything, and that it can be
  dismissed for that visit. The section already listed every other place the notice appears.

## [0.43.12] - 2026-12-01

### Fixed

- The frontend agent guidance's status-badge example now names badges that exist in
  `web/src/components/StatusBadge.tsx`, so an agent following it no longer writes an import that
  fails to compile. The section also describes both badge-map shapes (tone only, and tone with an
  icon) and says to type a badge over the generated contract's union when the contract has one, so
  a new contract value fails typecheck instead of rendering as a neutral badge.

## [0.43.11] - 2026-12-01

### Changed

- `docs/agents/issue-tracker.md` no longer carries the living-document header (Audience, Status,
  Owner, `Last reviewed`). Like the other skill settings files, it is configuration that the docs
  gate exempts from review dates, so no stray date invites a bump.

## [0.43.10] - 2026-12-01

### Changed

- The issue-tracker settings now say that a board `Priority`, `P3 - parked` included, only ranks
  an issue and never parks it. Only `wontfix`, the `deferred-trigger` label or
  `Track = Deferred trigger` park an issue, so `/what-next` lists ready P3 work instead of hiding it.

## [0.43.9] - 2026-12-01

### Fixed

- Two agent settings files now describe their own contents correctly. `docs/agents/workspace.md`
  names `records-audit` among the shared skills that read it, and the Doc map entry for
  `docs/agents/open-pr.md` in `docs/agents/docs.md` says the file holds the fast checks and the
  before-PR hook, not an issue-link setting.

## [0.43.8] - 2026-12-01

### Security

- The API client generator now uses `cross-spawn` 7.1.0, which fixes a critical advisory
  (GHSA-ghv9-86vm-4v8m: command injection on Windows when spawning batch files). The latest
  `@hey-api/openapi-ts` still pins 7.0.6, so an npm override in `web/codegen/package.json` holds
  the patched release until it moves. The generator never spawned a process here, since its
  configuration runs no post-processing commands, and the generated client is unchanged.

## [0.43.7] - 2026-12-01

### Changed

- build(deps): Bump the `npm-minor-and-patch` group in `/web` with 2 updates (#894)

## [0.43.6] - 2026-12-01

### Fixed

- The docs link check no longer fails a pull request or push when the 2008 bank MICR
  specification sheet cited in the MICR research document times out on the runner. Like the FSF
  font-exception FAQ, that one link is now checked by the weekly sweep and skipped on pull requests
  and pushes, so a branch that never touched the document is not turned red by it (#890).

## [0.43.5] - 2026-12-01

### Fixed

- The ledger-postings end-to-end tests pass again. They post as a scenario tenant dated today, and
  that tenant's fixture lease ended on 2026-11-30, so every posting after that date was refused for
  having no lease effective on it. That turned the E2E check red on `main` and every branch. The
  tenant's lease is now open-ended, so the tests can't expire, and a scenario test pins it. No seeded
  balance or golden figure changes (#892).

## [0.43.4] - 2026-11-30

### Changed

- `THIRD_PARTY_NOTICES.md` names the PDF fallback fonts added in #876, Noto Sans Arabic, Noto Sans
  Hebrew and Noto Sans CJK SC, under the SIL Open Font License 1.1, and points at the license texts
  kept beside them and copied into the build output.

## [0.43.3] - 2026-11-30

### Fixed

- Renaming a bank account in Settings now renames it everywhere: on Banking's account tabs, the
  dashboard's bank rows, the report and compliance-pack bank pickers, and the message that refuses a
  void for lack of held management fees. They used to keep the name the account was created with.
  Banking lists its accounts by their current names, ignoring case.
- A bank account created or renamed in Settings shows on Banking and the dashboard straight away,
  instead of up to 30 seconds later. A rename also refreshes the owner statement and the command
  palette's results.

## [0.43.2] - 2026-11-30

### Changed

- The accounting guide now says the scenario seeder writes as its seeded PMAdmin user, so the
  scenario org's history reads as an admin operating it; background jobs and the other seeders
  still write as the system.
- The open-pr fast-check guidance no longer lists the ruleset's Copilot review among the checks
  left to CI, since that review never posts and does not gate.

## [0.43.1] - 2026-11-30

### Changed

- The local-runs guide now says invariant globalization is set for every project in
  `Directory.Build.props`, and that compatibility normalization folds nothing in the test host, so
  PDF read-back tests compare exact code points.

## [0.43.0] - 2026-11-30

### Added

- Names in Simplified and Traditional Chinese, Japanese, Korean, Arabic and Hebrew now render in
  owner statements, compliance-pack covers and refund checks on both pre-printed and blank stock,
  instead of being refused as unsupported text. Arabic and Hebrew read right to left beside Latin
  text and numbers, and shared Han characters use Simplified Chinese forms.

### Changed

- Text that none of the bundled fonts can draw is still refused with the actionable
  unsupported-text message; emoji are not yet covered.
- Arabic in a fixed-height check field, such as the payee line, prints smaller so that it fits.
- The first build on a machine downloads the Chinese, Japanese and Korean font (about 33 MB) and
  checks it against a pinned hash, so it needs network access; later builds reuse a local cache.

## [0.42.12] - 2026-11-30

### Changed

- build(deps): Bump the `dotnet-minor-and-patch` group with 2 updates (#880)

## [0.42.11] - 2026-11-30

### Changed

- build(deps): Bump the `npm-minor-and-patch` group in `/web` with 9 updates (#879)

## [0.42.10] - 2026-11-30

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#877)

## [0.42.9] - 2026-11-30

### Fixed

- Refund checks are verified against the bank account's current stock and print settings before
  issuance. If the check can't render, the refund stays held and staff can retry after fixing the cause.
- Unsupported text in a refund check, owner statement, or compliance pack now produces an actionable
  message with a support reference.

## [0.42.8] - 2026-11-29

### Fixed

- The tenant ledger cancels the row highlight timer when you leave the page. A newer highlight for the same entry stays visible for its full interval.

## [0.42.7] - 2026-11-29

### Fixed

- Clarify when agents need explicit approval to reset the local database or payment fixtures, or to discard a Stripe sandbox run.

## [0.42.6] - 2026-11-29

### Fixed

- Stripe sandbox payout-review tests replay the original bank evidence across UTC midnight, preventing time-dependent CI failures.

## [0.42.5] - 2026-11-29

### Changed

- Container smoke tests now render a blank-stock refund-check sample to catch failures in the deployed image.

## [0.42.4] - 2026-11-29

### Fixed

- The audit event drawer shows money amounts with two decimal places, including zero, for past and new events.

## [0.42.3] - 2026-11-28

### Changed

- Merge pull request #867 from jwh3times/chore/take-skills (#867)

## [0.42.2] - 2026-11-28

### Removed

- The `mgmtFeeBps` field on a property: the `properties.mgmt_fee_bps` column (migration
  `M8_DropPropertyMgmtFeeBps`), the field on the property create, edit and detail API, and the
  unused Directory fee resolver. Property create and edit now answer an unknown field, a stale
  `mgmtFeeBps` included, with a 400 `invalid_request` instead of dropping it.

### Fixed

- **A property's management-fee override is gone, because no fee run ever applied it** (#785). A
  property could be given its own management-fee rate through the API, but the owner disbursement
  run always assessed the fee at the owner's default rate, on the owner's whole equity (ADR-018). So
  an override was stored, read back and silently ignored. The fee rate now lives only on the owner;
  a per-property rate waits for per-property equity decomposition (#310).

## [0.42.1] - 2026-11-28

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#865)

## [0.42.0] - 2026-11-28

### Added

- **End a lease or change its rent from the tenant's ledger** (#784). Ending a lease used to be
  possible only through an import or the seeders. The tenant ledger header now has **Edit lease**,
  beside **Late fees**. It edits the lease's end date, lifecycle status, lease rent and deposit
  required, and shows the tenant, unit and start date without letting them change. It saves only
  from its button, never from Enter in a field.
  - **Ending a lease** means setting its end date. The rent run then prorates the last month by
    actual days and charges nothing after it. A future end date, for a tenant who has given notice,
    is kept with whatever status is chosen.
  - **Rent already posted** from the end date's month on is listed when the end date changes. A month
    after the end is marked as a charge to void. The end month is marked as possibly needing a
    partial credit, since it may have been charged in full before the end date was set. Nothing is
    reversed automatically, and the dialog won't save a new end date until the ledger has loaded.
  - **A changed lease rent** replaces the old one for every month not yet charged, earlier months
    included if rent is run for them. Months already charged keep their amount. The dialog says so
    before it saves.

### Changed

- A lease saved as **ended** must now have an end date (#784). The status alone left its term open,
  so the rent run kept charging a lease that read as ended. Creating or updating such a lease is
  refused with a message on the end date.
- The entity import refuses a tenant row whose lease is past, former or ended but has no lease end
  date. The row error names the missing end date, and the row's tenant is no longer created.
- Saving a lease refreshes every screen it affects: occupancy and vacancy on property, unit and owner
  pages, the tenant list, the dashboard, the rent roll, search, and the rent and late-fee run
  previews.

## [0.41.8] - 2026-11-28

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#864)

## [0.41.7] - 2026-11-28

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#861)

## [0.41.6] - 2026-11-28

### Changed

- `npm run docs:format` and the docs gate now also format and check the `changelog.d/` fragments,
  so an unformatted entry fails on its own pull request instead of after the release stamps it.

### Fixed

- `npm run docs:check` passes on `main` again. The v0.41.5 release copied an unformatted changelog
  entry into `CHANGELOG.md`, which failed the **Web (lint + test + build)** check on every branch
  that caught up with `main`.

## [0.41.5] - 2026-11-27

### Changed

- **`AGENTS.md` now fits inside Codex's instruction budget** (#760). The file was 35,069 bytes,
  and Codex silently drops project instructions past 32,768 bytes, so Codex sessions never saw the
  end of Working Conventions or any of Agent Operating Notes. It is now about 22,300 bytes, and
  every always-needed rule and invariant still applies. Reference material moved behind one-line
  pointers:
  - the full command reference to `docs/runbooks/local-dev.md`, including a new "Builds, tests and
    the image" section
  - command traps to `docs/agents/local-runs.md`
  - the reasons for the row-level-security and platform-table rules to `docs/architecture.md`
  - the MCP server notes to the new `docs/agents/mcp.md`

  Claude Code, which loads the whole file on every request, now reads about a third less.

- `npm run docs:check` fails when `AGENTS.md` is over 25,000 bytes, measured as UTF-8 with CRLF
  line endings counted as LF (`scripts/check-docs-policy.mjs`). The documentation policy records
  why, and what to trim when a shared-skill sync pushes it over.

## [0.41.4] - 2026-11-27

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#858)

## [0.41.3] - 2026-11-27

### Fixed

- **Finalize again no longer shows a $0.00 difference that the server then refuses** (#775). In
  a reopened month's Finalize again view, a processor payout with one line on the month's last day
  and another after it could be ticked. Its in-month line counted toward the difference, so
  Finalize could be enabled at $0.00, and finalize then refused the payout because one of its
  lines falls after the month end. The lines read and finalize now use one check. The view shows
  such a line unticked and disabled, with the reason it belongs to a later month, and never counts
  or sends it. That includes a line ticked before a refusal and marked when the lines are read
  again. The lines read (`GET /api/accounting/reconciliations/{id}/lines`) adds an optional
  `notAssignableReason` to each line of a payout that finalize would refuse.

## [0.41.2] - 2026-11-27

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#855)

## [0.41.1] - 2026-11-27

### Changed

- build(deps): Bump the `npm-minor-and-patch` group in `/web` with 4 updates (#852)

## [0.41.0] - 2026-11-27

### Added

- **Open a confirmed run and see what it did to each tenant or owner** (#573). Run history counted
  "3 skipped" with no way to find which three, or why. Each run in history now opens its own page,
  from its period, and the panel shown after confirming a run links to it too. The page lists every
  target the run touched: posted, skipped or excluded, the amount, and in plain words why each one
  that did not post was skipped or excluded. Targets that need attention come first, each linked to
  the tenant's ledger or the owner's page; one that can no longer be found is still listed. A filter
  narrows the list to one outcome. When the run posted into a month whose owner statement was
  already issued, the page carries the same warning as the confirm panel.

### Changed

- The run preview and the run page word every reason a run records the same way, from one list. A
  reason the server adds without wording now fails the build instead of reaching a screen as code.

## [0.40.6] - 2026-11-27

### Changed

- **The run-detail API says what a confirmed run did to each target** (#573, step 1 of 2).
  `GET /api/operations/runs/{id}` now returns every target's run outcome (posted, skipped or
  excluded), the reason for each one that did not post, and who the target is today: the tenant and
  unit for a lease, the owner for an owner. A lease or owner that can no longer be found is still
  listed, without a name. Targets come back excluded first, then skipped, then posted, by name
  within each. Nothing calls it yet; the run page that shows it follows in the next step.
- The fourteen reasons a run records for a target it did not post are one published list, and each
  reason decides whether that target is skipped or excluded. The API contract publishes them, the
  run outcome and the target kind as enums, on the run detail and on the run preview's excluded
  reason. What runs post and what they store are unchanged.

## [0.40.5] - 2026-11-26

### Fixed

- **The dashboard shows a reconciliation's cleared lines as soon as it finalizes** (#774).
  Finalizing from Banking's reconcile-in-place screen cleared the ticked lines, but a dashboard read
  in the 30 seconds before kept showing the old uncleared count and trust figures until its cache
  expired. Every Banking write that refreshes an account now refreshes the dashboard too: the
  in-place finalize, a statement import's confirm, and every bank fee, transfer, fee sweep and
  owner contribution.

## [0.40.4] - 2026-11-26

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#848)

## [0.40.3] - 2026-11-26

### Changed

- build(deps): Bump `Stripe.net` from `53.1.0` to `53.2.0` (#806)

## [0.40.2] - 2026-11-26

### Changed

- build(deps): Bump the `npm-minor-and-patch` group in `/web` with 3 updates (#847)

## [0.40.1] - 2026-11-26

### Changed

- docs(agents): record the Vitest name filter and two e2e traps (#850)

## [0.40.0] - 2026-11-26

### Added

- **Edit a property from its page** (#783). The property page header now has **Edit**, beside
  **Transfer ownership**. It opens on the property as saved and changes its address, city, state and
  zip. Emptying the city, state or zip clears it. The management-fee override is not on the form
  and is saved as it was; ownership still changes only through **Transfer ownership**. The property
  page, the properties list, the owner's page, the property's tenant pages, search, statements, the
  rent roll and a run's issued-statement check show the new address with no reload.
- **Edit a tenant from their ledger** (#783). The tenant ledger header now has **Edit**, beside
  **Late fees**, for a tenant with or without a lease. It opens on the tenant as saved and changes
  their display name, contact email and phone, and lifecycle status (current, evicting or past).
  Emptying the email or phone clears it. The ledger header, the tenants list, property pages,
  search, the rent and late-fee run previews and the rent roll show the change with no reload.
- Both dialogs save on Enter or from their save button, report a missing or invalid field on that
  field before anything is sent, show the server's reason and its reference when it refuses the
  change, and work by keyboard.

### Changed

- The scenario catalogue gains `directory-edit-property-tenant`, which reaches
  `PUT /api/directory/properties/{id}` and `PUT /api/directory/tenants/{id}`, so neither route needs
  an exemption, and the coverage record says a browser test now reaches them. The accessibility scan
  covers both dialogs.

## [0.39.40] - 2026-11-25

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#846)

## [0.39.39] - 2026-11-25

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#845)

## [0.39.38] - 2026-11-24

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#844)

## [0.39.37] - 2026-11-24

### Changed

- build(deps): Bump `@testing-library/jest-dom` from `7.0.1` to `8.0.0` in `/web` in the testing-library group across 1 directory (#842)

## [0.39.36] - 2026-11-24

### Changed

- build(deps): Bump `oxlint-tsgolint` from `7.0.2007` to `7.0.2008` in `/web` in the npm-minor-and-patch group (#843)

## [0.39.35] - 2026-11-24

### Changed

- build(deps): Bump `dotnet/aspnet` from `aac50ce` to `aac50ce` (#841)

## [0.39.34] - 2026-11-24

### Changed

- Dependabot no longer proposes PostgreSQL majors for the local `postgres` image in
  `docker-compose.yml`: they are ignored until the PostgreSQL 19 upgrade is chosen (#839), which
  moves every PostgreSQL 18 pin together with production's Flexible Server version. Local
  development and CI stay on the major production targets.

## [0.39.33] - 2026-11-24

### Changed

- build(deps): Bump `CsvHelper` and 3 others (#826)

## [0.39.32] - 2026-11-24

### Changed

- build(deps): Bump `dotnet/sdk` from `fe0fd4e` to `8c6edfb` (#803)

## [0.39.31] - 2026-11-24

### Changed

- build(deps): Bump `dotnet/aspnet` from `12b1135` to `aac50ce` (#838)

## [0.39.30] - 2026-11-24

### Changed

- build(deps): Bump the `npm-minor-and-patch` group across 1 directory with 11 updates (#824)

## [0.39.29] - 2026-11-24

### Changed

- ci(deps): Bump `actions/create-github-app-token` from `3.3.0` to `3.4.0` in the actions-minor-and-patch group across 1 directory (#823)

## [0.39.28] - 2026-11-24

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#836)

## [0.39.27] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#835)

## [0.39.26] - 2026-11-23

### Changed

- docs(agents): add the test-proof settings and the Due board field (#834)

## [0.39.25] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#833)

## [0.39.24] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#832)

## [0.39.23] - 2026-11-23

### Changed

- Every Claude Code agent definition in `.claude/agents/` now sets `model: inherit`, so a subagent
  runs on the model of the session that launched it instead of a pinned Opus model or the tool's
  default. The Codex mirrors are unchanged, because the generator drops `model:`. No product
  behavior changes.

## [0.39.22] - 2026-11-23

### Added

- `docs/agents/guard.md` holds this repository's own rules for the shared guard hook
  (`scripts/guard.mjs`), on top of the rules it applies everywhere. It denies
  `docker compose down -v` and removing or pruning Docker volumes (each wipes `leasebook-pgdata`),
  `npx skills update`, and the operator-gated `az deployment` and
  `az postgres flexible-server restore`. It asks before `reset-db`, a payment-fixture reset and
  discarding a captured Stripe sandbox run, and protects `private/`, the `.env` files, the root
  `*.local` fixture bindings and `stripe-probe.local/`, the `node_modules/` folders the docs and
  API-client checks run from, and `.claude/settings.local.json`. The docs map lists the new file.
  No application behavior changes.

## [0.39.21] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#828)

## [0.39.20] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#827)

## [0.39.19] - 2026-11-22

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#822)

## [0.39.18] - 2026-11-22

### Changed

- `THIRD_PARTY_NOTICES.md` points at the `shared-skills` block in `AGENTS.md` for the skills that
  come from `jwh3times/skills` instead of listing them by hand, a list that had dropped `land` and
  `dependabot`. The attribution and license notices are unchanged.

## [0.39.17] - 2026-11-22

### Changed

- The Doc map's entry for the installed skills points at the `shared-skills` block in `AGENTS.md`
  instead of listing the `jwh3times/skills` skills by hand, a list that had dropped `land` and
  `dependabot`.

## [0.39.16] - 2026-11-22

### Added

- `docs/agents/dependabot.md`, the settings the `dependabot` skill reads when it reviews a
  Dependabot pull request here: the bumps reviewed in full even below a major, the installs CI
  runs, where each dependency is pinned, the stack facts a verdict must not get wrong, and the known
  fixes for Stripe.net, the `Microsoft.OpenApi` pin and a PostgreSQL major.

## [0.39.15] - 2026-11-22

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#818)

## [0.39.14] - 2026-11-21

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#817)

## [0.39.13] - 2026-11-21

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#816)

## [0.39.12] - 2026-11-21

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#815)

## [0.39.11] - 2026-11-21

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#813)

## [0.39.10] - 2026-11-21

### Fixed

- The docs spell check accepts `aspnet`, the ASP.NET Core runtime image a Dependabot bump names in
  the changelog, so pull requests no longer fail it on a section none of them wrote.

## [0.39.9] - 2026-11-21

### Changed

- build(deps): Bump dotnet/aspnet from `bfd912c` to `12b1135` (#802)

## [0.39.8] - 2026-11-20

### Changed

- **`docs/agents/merging.md` records the commit-body skip-directive trap.** GitHub skips a pull
  request's push and `pull_request` workflows when a skip directive appears anywhere in its head
  commit's message, the body included, and the required checks then stay pending. The new bullet
  says how to name the stamp commit without the directive, how to recover with an empty commit,
  and why a PR body that quotes it is harmless (the merge commit carries only the PR title).

## [0.39.7] - 2026-11-20

### Fixed

- **`deploy-dev` now deploys the commit CI tested** (#810). A `workflow_run` run's `github.sha` is
  `main`'s tip when it starts, so the dev deploy that follows CI on a merge would have built and
  tagged `version.yml`'s `[skip ci]` stamp commit (the run after `v0.39.6` started on it), or a
  later merge whose CI had not finished. It now checks out and tags the image with
  `github.event.workflow_run.head_sha`; a manual dispatch still deploys its ref's tip. The workflow
  stays skipped until the dev environment is configured, so nothing was deployed. ADR-058,
  `docs/agents/merging.md` and the Azure infrastructure guide are corrected to match.

## [0.39.6] - 2026-11-20

### Changed

- **The changelog moves from `per-merge` to `stamp-on-tag`** (#807, ADR-058, superseding ADR-057).
  A branch no longer predicts the version its merge will mint: `/ship` writes its entries to its own
  `changelog.d/<branch-slug>.md` fragment and never edits `CHANGELOG.md`. After each merge to
  `main`, the Version workflow runs the new `scripts/stamp-changelog.mjs`, which turns every
  untagged merge's fragments (or, with none, its PR title) into a dated section with its footer
  link, pushes one `chore(release): v<x.y.z> [skip ci]` commit through the release GitHub App the
  `main` ruleset lets bypass it, tags each merge commit, and creates its GitHub Release from that
  section. Open pull requests now merge in any order without renumbering, and a Dependabot merge
  gets its section without a backfill. No product behavior changes.
- **The required `CHANGELOG [Unreleased] updated` check keeps its name** but now checks fragments:
  it fails a branch that edits a version section or `[Unreleased]`, edits or deletes another
  merge's fragment, or adds one that does not parse, and it no longer exempts Dependabot.
- **The docs link check no longer excludes the predicted version's release links**, since no
  branch writes them any more.
- **The shared skills and canonical scripts are refreshed** from `jwh3times/skills`, so `ship`
  writes fragments.

## [0.39.5] - 2026-11-18

### Changed

- **Two more traps for reading CI, in `docs/agents/merging.md`.**
  - `gh run view --log-failed` refuses while any job of the run is still going, even after the
    failed job has finished. The guide gives the API call that reads a finished job's log at once.
  - A re-run replaces what a run reports, so a scan of past failures that reads only each run's
    conclusion misses every failure a re-run turned green. The guide says how to read each attempt.

## [0.39.4] - 2026-11-18

### Fixed

- **A web server that dies mid-run in CI e2e is now named, not hidden in dozens of failures**
  (#798). When a server Playwright starts for e2e crashes partway through a run, Playwright keeps
  going, and every later test fails with `net::ERR_CONNECTION_REFUSED`. This happened once with a
  V8 abort in the Vite dev server on Node 26.13.1, a known Node bug (nodejs/node#66870) fixed on
  Node's main branch but not yet released for 26.x. Every workflow Playwright run now goes through
  `scripts/e2e-server-crash.mjs`, which passes the run's output and exit code through unchanged.
  When the run shows a server abort, V8's crash dump or a refused connection to the SPA, it adds one
  `E2E web server crashed` error annotation that quotes the first sign and says to re-run the job.
  A crash still fails the job. A guard in the wrapper's tests fails any workflow Playwright run that
  doesn't go through it.

## [0.39.3] - 2026-11-18

### Changed

- **Fewer permission prompts for read-only agent commands.** The project's Claude Code allowlist
  (`.claude/settings.json`) gains 13 read-only commands that agent sessions run often. They cover
  board and label reads (`gh project item-list`, `field-list` and `view`, `gh label list`), waiting
  on and searching GitHub (`gh run watch`, `gh search`), package metadata (`npm ls`, `npm view`),
  `cygpath` and `nslookup`, and the Microsoft Learn and Context7 docs lookups. Nothing that writes,
  pushes or runs arbitrary code was added.

## [0.39.2] - 2026-11-18

### Changed

- **Agents read the repository's hard-won traps from the repository.** Three new guides under
  `docs/agents/` collect lessons that had lived only in one machine's session memory:
  `verification.md` (proving a test, guard or claim actually goes red), `local-runs.md` (running
  builds, tests, e2e and the docs gate locally without a false green) and `merging.md` (from an open
  PR to a finished merge: the ruleset, watching CI, merging several PRs and dependency PRs).
  `AGENTS.md` points at them, and the Doc map lists them. The `dotnet-api`, `postgres-specialist`
  and `react-frontend` agents gain sections on fixtures, the test host, the production image, schema
  facts EF configuration doesn't show and SPA test traps; `docs/agents/dev-flow.md` gains
  "Before implementing" and `docs/agents/issue-tracker.md` gains "Board mechanics".

## [0.39.1] - 2026-11-16

### Changed

- Bumped eight dependencies in `web/` (Dependabot, #790): `react-hook-form` from 7.91.0 to 7.92.0,
  `@testing-library/user-event` from 14.6.9 to 14.6.10, `jsdom` from 31.0.0 to 31.0.1,
  `markdownlint-cli2` from 0.24.0 to 0.24.1, `msw` from 3.0.4 to 3.0.5, `oxlint-tsgolint` from
  7.0.2006 to 7.0.2007, `prettier` from 3.9.10 to 3.10.1 and `vite` from 8.3.7 to 8.3.8.

## [0.39.0] - 2026-11-15

### Added

- **Edit an owner from their page** (#782). The owner page header now has **Edit**. It opens on the
  owner as saved and changes their name, initials, contact email and phone, default management-fee
  rate and reserve floor. The rate is entered as a percent to the hundredth (8.25%) and saved
  exactly; leave it blank for no default rate. Emptying an email, phone or initials clears it, and a
  field you don't touch is saved as it was. A new rate or reserve floor replaces the old one and is
  used from the next fee and disbursement run; runs already made are not recalculated, and the
  dialog says so. The audit log records the change with its before and after values. Because the
  rate and reserve floor are money policy, the dialog saves only from **Save owner**, never from
  Enter in a field, and a value out of bounds is reported on its field before anything is sent. The
  owner page, the owners and properties lists, property and tenant pages, search, the dashboard, run
  previews and the owner's statements show the change with no reload. When the server refuses the
  change, the dialog shows the reason and its reference. It works by keyboard.

### Changed

- **The owner read returns the owner's initials.** `GET /api/directory/owners/{id}` now includes
  `initials`, so an edit made from it sends every field `UpdateOwner` replaces and no longer clears
  the initials.
- The scenario catalogue gains `directory-edit-owner`, which reaches `PUT /api/directory/owners/{id}`,
  so that route needs no exemption, and the coverage record says a browser test now reaches it. An
  integration test pins that an edit keeps the initials, and the accessibility scan covers the
  dialog.

## [0.38.0] - 2026-11-15

### Added

- **Give a tenant a lease from their ledger, with no import** (#781). The ledger header now has
  **Add lease**. Choose a property, then one of its units: vacant, available units are listed first,
  and every unit says in words whether it is occupied today or unavailable. An occupied or
  unavailable unit can still be chosen. Enter a start date, an end date if the lease has one (leave
  it blank for month to month), the lease rent, which starts at the unit's asking rent and can be
  changed, the deposit required, and whether the lease is active or pending. Creating a lease posts
  nothing: no rent is charged and no deposit is collected, which stays the ledger's deposit action.
  Late-fee terms are set afterwards with **Late fees**. The ledger header shows the lease in effect
  today, so a pending lease, or one that starts later, is saved but appears there only once it is in
  effect; the dialog says so. A lease in effect today shows at once on the ledger, and its unit
  reads as occupied on the property page, the properties list, the owner's page and the dashboard,
  with no reload. A term that overlaps another lease for the tenant or the unit is refused, and the
  dialog shows the reason and its reference. The dialog says while the properties or a property's
  units load, offers a retry when they can't be read, and says when there is no property or unit to
  choose. It works by keyboard.

### Changed

- Adding or editing a unit now also refreshes the add-lease unit list.
- The scenario catalogue gains `directory-add-lease`, which sets up a tenancy by keyboard
  (property, unit, tenant, lease) and reaches `GET /api/directory/units` and
  `POST /api/directory/leases`, so neither route needs an exemption, and the coverage record says a
  browser test now reaches them. An integration test pins that
  creating a lease writes no journal entry, and the accessibility scan covers the dialog.

## [0.37.0] - 2026-11-15

### Added

- **Add a unit to a property, and edit one, from the property page** (#780). The Units card now has
  **Add unit**, and each unit row has **Edit**. A unit has a label (required, up to 60
  characters), an asking rent and an availability, available unless you choose unavailable. Two
  units of one property may share a label. A unit can't be moved to another property or deleted;
  marking it unavailable is how one is retired. A new unit has no lease, so it counts as vacant
  straight away: the property's occupancy, the properties and owners lists, search and the
  dashboard's vacancy all show it without a reload. A changed label shows on the tenant list and
  tenant pages too. When the server refuses a unit, the dialog shows its message and reference.
  Both dialogs work by keyboard.

### Changed

- **The Units card's rent column is now headed Asking rent.** It is what a unit is offered at, and
  it charges nothing: rent charges are made from the lease rent of the lease in effect. The
  glossary defines both terms.
- The scenario catalogue gains `directory-add-edit-unit`, which reaches
  `POST /api/directory/units` and `PUT /api/directory/units/{id}`, so neither route needs an
  exemption. The coverage record says a browser test now reaches them.

## [0.36.1] - 2026-11-14

### Changed

- The roadmap lists the bank-register workflows shipped in 0.34.0 to 0.36.0: a sweep of the
  property manager's held fees, an owner's contribution into trust, and a vendor payment from an
  owner's funds. It also says that a vendor directory, work orders and invoice approval stay in the
  maintenance phase.

## [0.36.0] - 2026-11-14

### Added

- **Record a vendor payment from an owner's funds in trust from the bank register** (#745). On an
  operating trust account, **Fee or transfer** now offers **Vendor payment**, for paying someone
  who worked on one of an owner's properties, such as a plumber, from that owner's money in trust.
  A security-deposit trust account and the PM operating account have no such choice. Choose the
  property and type the payee's name, what the payment was for and, if you like, a reference such
  as a hand-written check number or an ACH trace. You don't choose the owner: the payment is
  charged to whoever owns the property on its date, so one dated before an ownership transfer
  charges the earlier owner. The payment is dated the organization's today and can't be dated
  later. It lowers the bank and that owner's balance by its amount, and it appears under Operating
  expenses on the owner's statement and the property's, and in the owner portal. The reference is
  added to the register line's description, so you can find it by searching the register; nothing
  requires it to be unique, and it has nothing to do with refund-check numbers. The dialog says so
  while it loads the account's purpose and the properties, and offers a retry if either can't be
  read. It works by keyboard, and staff can use it. Through the API it is the bank-adjustment kind
  `vendor-payment`, with `propertyId`, `payee`, `description` and an optional `reference`.

### Changed

- **A vendor payment may spend the owner's whole balance, reserve included, and no more.** An
  owner's reserve limits what is disbursed to the owner; it doesn't block the repair it is kept
  for. A payment larger than the owner's balance is refused with `reserve_floor` (409), and the
  message says to record an owner contribution first. Disbursements keep their reserve floor and
  their wording.
- **A vendor payment is refused unless it comes from an operating trust account.** A payment from
  a security-deposit trust account or the PM operating account is refused with
  `vendor_payment_bank_not_operating_trust` (422), however it is posted. A property that isn't one
  of the organization's is refused with `property_not_found` (422), and a request that names an
  `ownerId` is refused (400). Nothing is posted in any of these cases. The other bank-adjustment
  kinds now refuse a `payee` or `reference` (400) rather than ignore it.
- ADR-014 and ADR-037 gain addenda for the vendor payment. The accounting guide and the product
  scope describe it, and the vendor directory, work orders and invoice approval stay in the later
  maintenance phase. The scenario catalogue gains `vendor-payment-from-register`, which covers
  `VendorPaid`, so that event no longer needs an exemption.

## [0.35.0] - 2026-11-14

### Added

- **Record an owner's contribution into the operating trust account from the bank register**
  (#744). On an operating trust account, **Fee or transfer** now offers **Owner contribution**, for
  an owner's own money paid into trust, such as a float for a repair or to cover a negative balance.
  A security-deposit trust account and the PM operating account have no such choice. Choose the
  owner and the property; the property is chosen for you when the owner has only one. The
  contribution is dated the organization's today and can't be dated later. It raises the bank and
  that owner's balance by its amount, and it appears in the Contributions section of the owner's
  statement and the property's, and in the owner portal. The dialog says so while it checks the
  account's purpose, the owners and their properties, and offers a retry if one can't be read. It
  works by keyboard, and staff can use it. Through the API it is the bank-adjustment kind
  `owner-contribution`, with `ownerId` and `propertyId`.

### Changed

- **An owner contribution is refused unless it goes into an operating trust account, for the
  property's owner on its date.** A contribution into a security-deposit trust account or the PM
  operating account is refused with `contribution_bank_not_operating_trust` (422), however it is
  posted. A property that doesn't belong to the owner on the contribution's date, after any
  ownership transfer, is refused with `property_not_owned` (422). Nothing is posted either way. The
  other bank-adjustment kinds now refuse an `ownerId` or `propertyId` (400) rather than ignore it.
- ADR-014 and ADR-037 gain addenda for the owner contribution, and the accounting guide describes
  it. The scenario catalogue gains `owner-contribution-from-register`, which covers
  `OwnerContribution`, so that event no longer needs an exemption.

## [0.34.0] - 2026-11-14

### Added

- **Sweep the property manager's held fees to the PM operating account from the bank register**
  (#743). On a trust account, operating or security-deposit, **Fee or transfer** now offers
  **Sweep PM fees**; the PM operating account has no such choice. The PM operating account is
  chosen for you when the organization has one. The sweep is dated the organization's today and
  can't be dated later. The amount is prefilled with the most that can be swept on the chosen
  date, which is the lowest management fees held in that account on that date or after. It is read
  again when the date changes, and you can lower it. **Record sweep** waits while that figure loads.
  It is blocked, with a retry, if the figure can't be read. A sweep into a closed period or a
  reconciled month of either account is refused, as a bank fee is. The dialog works by keyboard,
  and staff can use it. The figure comes from a new read,
  `GET /api/accounting/banks/{bankAccountId}/held-fees?from=`, which returns the fees held today and
  the lowest from that date on, and changes nothing.

### Changed

- **A fee sweep is held to the same floor as a bank fee and a transfer.** A sweep larger than the
  lowest management fees held in its account on its date or after is refused with
  `pm_fees_insufficient` (409), and nothing is posted. Before, only today's balance was checked
  (`insufficient_liability`), so a backdated sweep could take an earlier day's held fees below zero.
  A sweep that doesn't come from a trust account, or doesn't go to a PM operating account, is
  refused with `sweep_bank_invalid` (422), naming the end at fault, through the API as well as the
  screen. Before, it failed as an unknown account.
- ADR-014 and ADR-037 gain addenda for the sweep, and the accounting guide describes it. The
  scenario catalogue gains `pm-fee-sweep-from-register`, which covers `PMFeesSwept` and the held-fees
  read, so that event no longer needs an exemption.

## [0.33.2] - 2026-11-13

### Changed

- Bumped three development dependencies in `web/` (Dependabot, #772): `@testing-library/user-event`
  from 14.6.8 to 14.6.9, `oxlint` from 1.92.0 to 1.93.0, and `vite` from 8.3.6 to 8.3.7.

## [0.33.1] - 2026-11-13

### Changed

- Bumped QuestPDF from 2026.9.1 to 2026.9.2 (Dependabot, #773).

## [0.33.0] - 2026-11-13

### Added

- **Finalize a reopened past month again from Banking** (#656). In the reconciliation history, a
  month that was unlocked now offers **Finalize again**, which opens that month's reconcile view in
  place under its row. The statement ending balance is prefilled from the stored one and can be
  corrected; a correction is kept in the audit trail. The view lists every unreconciled line dated
  through the month's last day, cleared or not, with none ticked: tick the lines that month's
  statement shows, and lines from one processor payout tick together. The difference updates as you
  tick, and Finalize is offered at $0.00. An uncleared line you tick is cleared as the month closes,
  and lines the month reconciled before stay reconciled. Refusals appear in the view and name the
  month to act on first: a later month still finalized, an earlier month still reopened, a line that
  can't be assigned to this month. It works by keyboard, and staff can use it as well as
  administrators; unlocking stays an administrator's action.

### Changed

- The diagnostics runbook's invariant-sweep triage covers I12. A finalized month whose statement no
  longer matches the lines it reconciled is fixed by unlocking the account's months from the latest
  back and finalizing them again in order, not by a correction entry, which the locked month refuses.
  A line reconciled into a month dated after it has no screen fix and is escalated as a data repair
  (#758).

## [0.32.20] - 2026-11-12

### Changed

- `/what-next` puts an active handoff first: when `handoff_map.json` names one for this repository,
  the report leads with it and recommends `/lets-go`, and one whose document has not reached this
  machine is shown as pending. It still changes nothing, and a machine without the handoffs config
  skips the check.

## [0.32.19] - 2026-11-12

### Added

- `/what-next`, a shared skill from `jwh3times/skills`, reports what to work on next. It reads the
  open issues, open PRs and the board, and ranks the work by `Priority` and then `Rank`, per the new
  `Priority order` setting in `docs/agents/issue-tracker.md`. It names one item and the command that
  takes it, and changes nothing on GitHub. The development flow's routing points at it when nothing
  is chosen yet.

## [0.32.18] - 2026-11-12

### Changed

- Bumped the `dotnet/aspnet` `10.0-noble-chiseled` runtime image digest (Dependabot, #753). The
  migrator stage stays on the `aspnet:10.0` tag at its current digest: Dependabot had moved it to
  `aspnet:11.0`, which holds only the .NET 11 runtime, and .NET 11 is deferred (#761).

## [0.32.17] - 2026-11-12

### Changed

- Bumped the `dotnet/sdk` `10.0` build image digest (Dependabot, #763).

## [0.32.16] - 2026-11-12

### Changed

- Bumped the EF Core, ASP.NET Core and `Microsoft.Extensions.ApiDescription.Server` packages and
  `dotnet-ef` from 10.0.14 to 10.0.15, `Microsoft.OpenApi` from 2.12.2 to 2.13.0 (which
  `Microsoft.AspNetCore.OpenApi` 10.0.15 requires), the OpenTelemetry hosting and ASP.NET Core
  instrumentation packages to 1.21.0, `dotnet-reportgenerator-globaltool` from 5.5.12 to 5.6.0 and
  `dotnet-stryker` from 5.0.0 to 5.1.0 (Dependabot, #764).

## [0.32.15] - 2026-11-12

### Changed

- Bumped `@vitejs/plugin-react` from 6.2.1 to 6.3.0 and `monocart-coverage-reports` from 3.2.0 to
  3.2.1 in `web/` (Dependabot, #767).

## [0.32.14] - 2026-11-12

### Changed

- The contributor checklist, the `ship` fast checks and the `end-session` generated-config check now
  include `node scripts/sync-mcp.mjs --check`, so a stale `.codex/config.toml` is caught before CI
  rejects it.

## [0.32.13] - 2026-11-11

### Added

- Shared MCP servers for agent sessions: `.mcp.json` lists Microsoft Learn, Context7 and
  Playwright for Claude Code, and `scripts/sync-mcp.mjs` generates the matching
  `.codex/config.toml` for Codex. CI fails when the generated file is stale. `AGENTS.md` says when
  to use each server, and why there is no GitHub or database server.

## [0.32.12] - 2026-11-11

### Changed

- Dependabot no longer proposes .NET 11 updates: the majors of the runtime-versioned `Microsoft.*`
  packages, `dotnet-ef`, the EF Core 11 providers (`Npgsql.EntityFrameworkCore.PostgreSQL`,
  `EFCore.NamingConventions`) and the `dotnet/*` base images are ignored until the .NET 11
  migration is chosen (#761). Patch and minor releases of the .NET 10 line still arrive as before.

## [0.32.11] - 2026-11-11

### Changed

- `AGENTS.md` is about a quarter shorter (41.8k to 32.4k characters), under Claude Code's
  large-memory-file warning, so every agent session spends less context on it. Shipped-work history
  now lives only in this changelog and the ADRs, and the coverage, mutation, scenario-catalogue,
  `perf-probe`, `capabilities` and Stripe sandbox commands are reached through the docs that own
  them. No rule, invariant or trap was removed.

## [0.32.10] - 2026-11-11

### Added

- **Invariant I12.** The core sweep, nightly and `check-invariants`, now reports any finalized bank
  reconciliation whose reconciled lines no longer net to its statement, or that reconciled a line
  dated after its month (#656).
- `GET /api/accounting/reconciliations/{id}/lines` returns what a month's reconciliation can be
  finalized against: the balance already reconciled through that month, and every unreconciled bank
  line dated through its last day. The screen for finalizing a reopened past month again, which reads
  it, comes next (#656).

### Changed

- **Months reconcile in order for each bank account.** Finalizing a month is refused while a later
  month is finalized (`reconciliation_later_month_finalized`) or an earlier one is reopened
  (`reconciliation_earlier_month_reopened`). Unlocking a month is refused while a later month is
  finalized. Each refusal names the month to deal with first. To correct April when May and June are
  finalized, unlock June, then May, then April, and finalize them again in the other direction. A month
  after the organization's current month can't be started or finalized
  (`reconciliation_period_in_future`) (#656).
- Finalizing a month again replaces its stored report. The new report also records when the month
  first closed, who reopened it and why, and when it closed again; the report it replaced stays in the
  audit trail (#656).
- The demo organization's finalized April 2026 Operating Trust reconciliation now marks the four
  cleared lines it reconciled as reconciled, so April nets to its 250,450.14 statement. No balance
  moves; those four register lines now read **Reconciled** instead of **Cleared** (#656).

### Fixed

- **A month reconciles to its own statement** (#656). A reconciliation's cleared balance used to be
  every cleared line on the account, whatever its month, and finalizing reconciled all of them. So a
  past month unlocked and finalized again could only balance at today's figure, and it swept in the
  lines of every month since. A month's cleared balance is now what earlier months and this one
  reconciled, plus the lines assigned to it as it is finalized, and finalize reconciles only those.
  A line is assigned to the statement that shows it paid, not the month it was dated: a check
  written on 28 April and paid on 3 May counts in May. Only a line dated on or before the month's last
  day can be assigned (`reconciliation_line_not_assignable`). Only the organization's current month
  may be finalized without naming its lines; any other month must name them
  (`reconciliation_lines_required`), and an uncleared line named is cleared.

## [0.32.9] - 2026-11-10

### Changed

- Bumped the web dependencies `@tanstack/react-query` and `@tanstack/react-query-devtools` from
  5.106.1 to 5.107.1, `cspell` from 10.4.0 to 10.4.1, and `oxlint` from 1.91.0 to 1.92.0.

## [0.32.8] - 2026-11-10

### Fixed

- Reconcile-in-place on Banking reconciles the organization's current month, taken from the time
  zone its settings keep, instead of the month on the viewer's own clock (#740). A staff member on
  the other side of a month boundary from the organization, such as someone in Eastern time just
  after midnight on the 1st for a Pacific organization, finalized and locked the next month and
  left the one just ended unreconciled. While the organization's settings are still loading or
  could not be read, Finalize is disabled with the reason beside it, and a failed read shows its
  support reference and a Retry.

## [0.32.7] - 2026-11-10

### Changed

- The installed-skills check (`scripts/check-skills.mjs`) reads the version 2 `skills-lock.json`
  that `skills` CLI 1.8.0 writes, whose hashes no longer depend on line endings, so the shared
  skills install with the current CLI instead of a pinned 1.7.4 (#748). The lock is now version 2;
  no skill's content changed.

## [0.32.6] - 2026-11-10

### Changed

- Settled the four journal events that only the seeders post (#556). `BalanceForward` stays
  seed-only: its scenario-catalogue exemption is now permanent, since onboarding posts
  `OpeningBalance` instead. A fee sweep, an owner contribution and a vendor payment each get a
  screen in Phase 1, and their exemptions now name the issues that build them (#743, #744, #745).
  The glossary gains Owner contribution, Fee sweep and Vendor payment.

## [0.32.5] - 2026-11-09

### Changed

- An ADR-014 addendum records how a reopened past month is to be finalized again, which #656 will
  build; no behavior changes yet. A month reconciles to its own statement: its cleared balance is
  the lines its own and earlier reconciliations counted, plus the cleared lines assigned to it,
  which must be dated by its last day. Each bank account's months finalize and unlock in order, no
  month after the organization's current one can be reconciled, and a new invariant, I12, will
  check that every finalized month still balances. The glossary gains Reconciliation and Cleared
  balance.

## [0.32.4] - 2026-11-09

### Changed

- The accounting guide and the local-development runbook now describe invariant I11 as the check
  makes it: no bank's held management fees, trust or PM operating, may go below zero, whatever took
  them there. That covers a bank fee, a transfer, a processor fee larger than the one quoted, or a
  staff void, where the docs had named only the fee and the transfer. The accounting guide and the
  coverage record now list the PM contribution among what the bank register records. An ADR-037
  addendum adds the contribution to the money that cannot be dated after the organization's today
  (#737).

## [0.32.3] - 2026-11-09

### Changed

- Bumped the web dependencies `@tanstack/react-query` and `@tanstack/react-query-devtools` from
  5.105.3 to 5.106.1, `@tanstack/react-virtual` from 3.14.25 to 3.14.26, `@playwright/test` from
  1.64.1 to 1.65.0, `msw` from 3.0.3 to 3.0.4, `oxlint` from 1.90.0 to 1.91.0, `oxlint-tsgolint`
  from 7.0.2005 to 7.0.2006, and `vite` from 8.3.5 to 8.3.6.

## [0.32.2] - 2026-11-09

### Changed

- Bumped the web test dependency `jsdom` from 30.1.3 to 31.0.0, a major version. It is used only as
  the Vitest test environment, and none of its breaking changes reach the web app's tests.

## [0.32.1] - 2026-11-09

### Changed

- Bumped `OpenTelemetry.Instrumentation.AspNetCore` from 1.20.1 to 1.20.2, and the test
  dependencies `xunit.v3.mtp-v2` and `xunit.v3.extensibility.core` from 4.0.2 to 4.0.3.

## [0.32.0] - 2026-11-09

### Added

- **Record a PM contribution from the bank register.** On a trust account, **Fee or transfer** now
  offers a third choice, **PM contribution**: the property manager's own money paid into that
  account. It joins the management fees held there, so a bank fee or a transfer dated on the same
  day or later can be paid from it, and the trust equation still balances. A contribution is never
  counted as fee income: the management-fee income report leaves it out, and its void too. It goes
  only into a trust account; one aimed at the PM's operating account is refused with
  `contribution_bank_not_trust` (422), through the API as well as the screen. Like a bank fee, it is
  refused in a closed period or a reconciled month (#720).

### Changed

- **A staff void can no longer push a bank's held management fees below zero.** A void that would
  take fees the account no longer holds on its date or later is refused with `pm_fees_insufficient`
  and nothing is posted. Voiding a management fee that has already been swept out is one example.
  The message names the account and how much is missing. A void into a reconciled or closed month
  is refused for the locked month first. Payment returns, refund-check voids and onboarding
  re-imports reverse entries exactly as before (#720).
- Every `pm_fees_insufficient` refusal now says how to get past it: record a PM contribution dated
  on or before the charge. The exception is a void in the PM's operating account, where a
  contribution cannot go. The payout review's remedy reads "Record a PM contribution to that
  account, then post again" (#720).

## [0.31.4] - 2026-11-08

### Fixed

- The audit log now asks the server for its events and its filter choices each time it opens.
  Before, an event written moments earlier on another screen (a new owner, a posted payment) stayed
  missing for up to 30 seconds, and a person who had just acted for the first time was missing from
  the actor filter for up to five minutes. While the fresh read loads, the rows already on screen
  stay put; paging and filtering within the open page behave as before (#712).

### Changed

- The `react-frontend` guidance now covers a read that nearly every write changes: it is fetched again when
  its page opens instead of relying on each mutation to refresh it. The audit trail is the example
  (#712).

## [0.31.3] - 2026-11-07

### Fixed

- ADR-033 and ADR-019 no longer say the late-fee run assesses on the UTC date. Each carries a dated
  addendum pointing to ADR-037's amendment: since 0.30.0 the assessment date is the organization's
  today, the date in its time zone. Their decision text is unchanged, and the ADR index lists ADR-037
  as amending both. The accounting guide's late-fee section, which still said "the real server
  date", now says the same. Nothing the app does changes (#721).
- The `dotnet-api` guidance now says where a server-side "today" comes from:
  `TimeProvider.TodayIn` in the organization's zone, through the module's `IOrgTimeZone` port, or
  `HostOrgCalendar` in the host. It is never the UTC date. Until now only the `trust-accounting`
  guidance said so (#721).

## [0.31.2] - 2026-11-07

### Fixed

- **Enter in a field no longer issues a refund check, applies held funds or transfers a property.**
  These dialogs, and the per-lease late-fee override, now save only from their button. The button
  checks the fields first, as the bank fee or transfer dialog already did: a value outside a field's
  limits, such as a rent due day after the 28th or an effective date after today, is refused in the
  field. Focus moves to that field and nothing is sent. Enter on the focused button still saves, so
  the keyboard path is unchanged (#711).
- The apply held funds dialog now says when the organization's settings can't be loaded, with a
  retry. Apply was already disabled then, and the reason only appeared after pressing Enter (#711).

### Changed

- An ownership transfer dated after the organization's today is now refused by the date field's
  own limit. The dialog's separate "can't be in the future" message is gone (#711).

## [0.31.1] - 2026-11-07

### Fixed

- Two payment tests no longer fail on a CI run between midnight UTC and midnight in the
  organization's time zone, when the UTC date is already the organization's tomorrow. The simulated
  payment test's failing ledger now posts a processor's receipt with the same command the app uses,
  which takes the bank's date as given rather than holding it to staff's today. The held-payout test
  now builds "tomorrow" the way the settlement engine does, from the UTC date. Nothing the app does
  changes.

## [0.31.0] - 2026-11-06

### Added

- **Record a bank fee or a transfer between trust accounts from the bank register.** On a trust
  account, **Fee or transfer** opens a dialog for the amount, the date (the organization's today by
  default), a description and an internal note. A transfer goes only to another trust account. On
  the PM's operating account the button is **Bank fee**. Saving refreshes every register and balance
  the entry touched. Enter never records it, and the button checks the fields before anything is
  sent. Interest is still not offered until #307 settles whom it belongs to (#553).
- The nightly trust-invariant sweep and `check-invariants` gain **I11**: the management fees held
  in each bank are never negative (#553).

### Changed

- **A bank fee or a transfer is paid only from the management fees the PM holds in that account.**
  One larger than the fees held there on or after its date is refused with `pm_fees_insufficient`,
  and nothing is posted. The message says how much the account holds and no longer calls a bank fee
  or a transfer a "processor fee". Owner and tenant money is never used to pay either (#553).
- **A transfer moves money between trust accounts only.** A transfer to or from the PM's operating
  account is refused with `transfer_bank_not_trust` (422), through the API as well as the screen.
  Moving the PM's fees out of trust stays the fee sweep's job (#553).
- A bank adjustment dated into a reconciled or closed month is refused as locked before its fees are
  checked, so the refusal names the month rather than the fees (#553).

## [0.30.5] - 2026-11-06

### Changed

- Bumped the web dependencies `@tanstack/react-query` and `@tanstack/react-query-devtools` from
  5.105.0 to 5.105.3, `@tanstack/react-virtual` from 3.14.24 to 3.14.25, `@vitejs/plugin-react` from
  6.1.2 to 6.2.1, and `vitest` and `@vitest/coverage-v8` from 5.0.5 to 5.1.0.

## [0.30.4] - 2026-11-06

### Changed

- Updated the `dotnet/aspnet` 10.0 base images, the migrator's and the chiseled runtime's, to their
  latest digests.

## [0.30.3] - 2026-11-06

### Changed

- Updated the `dotnet/sdk` 10.0 build image to its latest digest.

## [0.30.2] - 2026-11-06

### Changed

- Bumped the CI action `actions/setup-dotnet` from 6.0.0 to 6.1.0 in every workflow that uses it.

## [0.30.1] - 2026-11-06

### Changed

- The issue-tracker guidance describes the project board's two new fields. `Priority` (`P0 - now`
  to `P3 - parked`) ranks how important an item is, whether or not it is blocked. `Rank` gives one
  strict order across both trackers. Sort the board by `Rank` for the priority order. New issues
  and human follow-ups get both fields when they are added to the board, as they already get
  `Track` and `Gate`.
- The triage-label guidance adds a `blocked` label. It marks an issue that cannot move today
  because it waits on another open issue or an outside party, and the issue names what it waits
  on. It never goes on a `deferred-trigger` issue. Work that can be picked up now is open, carries
  neither `blocked` nor `deferred-trigger`, and is `ready-for-agent` or `ready-for-human`.

## [0.30.0] - 2026-11-05

### Added

- **Each organization's books keep its own time zone.** Settings has a time zone on the Organization
  card: Eastern by default, or Central, Mountain, Arizona, Pacific, Alaska or Hawaii. Only an
  administrator can change it, the change is in the audit trail, and saving another card never resets
  it. A change moves no date already posted (#642).

### Changed

- **Money dated after the organization's today is refused.** A payment, a deposit or prepayment
  collected or applied, deposits moved with a property sale, a void, a refund check or its void, and a
  bank fee, interest or transfer cannot be dated after today, and the refusal names today's date. A
  charge or a credit can still be billed ahead, and so can the rent, late-fee and owner-disbursement
  runs. A payment a processor settles keeps the date its bank gave. An ownership transfer dated in the
  future is now refused the same way as money, where before it was a field error (#642).

### Fixed

- From about 7 or 8 p.m. Eastern until midnight, LeaseBook took tomorrow's date as today's. A payment,
  charge or credit opened in the ledger composer was dated tomorrow, and so was a deposit or prepaid
  credit applied from the apply dialog, which has no date field to correct. A void with no date of its
  own, the late-fee run's assessment, a refund check's default date and its alignment test page did the
  same. Which lease counted as current, the dashboard's payments this month, and the month a statement,
  run preview or report opened on could jump to the next day or month. All of these now use the
  organization's own date. A screen that posts money waits for the organization's settings before
  offering a date, and says so if they cannot be read (#642).
- The production container could not have resolved any US time zone, because its base image carries
  no time-zone data. The image now includes it, and the host refuses to start if any of the seven zones
  cannot be resolved, rather than falling back to UTC dates (#642).

## [0.29.1] - 2026-11-04

### Fixed

- The `dotnet-api` guidance now gives the dispatcher's whole pipeline: telemetry outermost, then
  validation, then the handler, for commands and queries alike. It named only the validation step,
  which hid the decorator that records every dispatch's span, a validation failure or a handler's
  exception included (#704).
- The `react-frontend` guidance's form rule now cites #711 for the money dialogs: Enter does not post
  money in them, and their save will run the fields' own checks first. It said the question was
  still open under #561. The coverage baseline keeps what was measured before the import wizard could
  save a column mapping, and adds that its map step now saves one and a browser test reaches the
  route (#714).

## [0.29.0] - 2026-11-04

### Added

- **The statement import wizard can save a column mapping.** On the step that maps a bank CSV's columns,
  the operator can name the columns just chosen and save them for that bank account. The next import into
  the account offers the mapping in its list of saved mappings, and choosing it fills in the columns.
  Until now the wizard offered saved mappings that nothing in the product could save, so an organization
  not seeded with one always saw "No saved mappings yet". Saving a name the account already has replaces
  that mapping, and the wizard says so before the save. Saving waits until the saved mappings have been
  read, so that warning cannot be missed, and a save that fails shows the reason and a support reference
  without stopping the import (#567).

## [0.28.11] - 2026-11-04

### Fixed

- A screen reader now hears which row each action in the staff payment list and the portal
  invitation list belongs to. "Retry operation", "Post return" and "Close review…" read the same on
  every payment, and "Replace invitation", "Cancel invitation" and "Retry test delivery" the same on
  every invitation, so a list of buttons gave no way to tell them apart. Each is now named for its
  row: the payment's reference, or the invitation's address and expiry, which tells apart two open
  invitations to one address. The visible labels are unchanged (#571).

## [0.28.10] - 2026-11-04

### Fixed

- On the two-factor step of sign-in, focus now starts in the "Authentication code" field. A keyboard
  user who pressed Enter on their password used to land on nothing and had to Tab to the field.
  Switching to a recovery code focuses the "Recovery code" field, switching back focuses the
  authentication code again, and an expired sign-in attempt returns focus to the Email field. Each
  step is now drawn fresh, so the "Sign in" button no longer turns into "Use a recovery code" in
  place (#574).

## [0.28.9] - 2026-11-04

### Fixed

- After a property is created, the owners list and the owner's own page show the owner's new
  property count and list it straight away. Until now they kept the old count, 0 for an owner's first
  property, for up to 30 seconds. Creating an owner, a property or a tenant also refreshes the command
  palette's search results, so a new record can be found at once (#559).

## [0.28.8] - 2026-11-04

### Fixed

- Pressing Enter in a field now submits the New owner, New property and New tenant dialogs, the New
  and Edit bank-account dialogs, and the Organization and Late fees cards in Settings. Before, Enter
  did nothing, and the only keyboard path was to Tab to the button. The fields' own checks now run
  before anything is sent, so a management fee over 100%, a malformed email or a rent due day past
  the 28th is refused in place without a request. These were refused by the server before, so
  nothing wrong was stored. A two-decimal management fee such as 8.25% is now accepted. The dialogs
  that post or move money (refund check, apply, late-fee override, transfer of ownership) are
  unchanged (#561).

## [0.28.7] - 2026-11-04

### Changed

- The web unit suite now runs in the `America/New_York` time zone on every machine, and each test
  starts at 22:00 local time, when the UTC date is already the next day. CI runs in UTC, where code
  that takes "today" from the UTC date gets the right day, so a test of that kind of bug passed
  there and failed only on a US machine in the evening. Now such a test fails wherever the suite
  runs, which is the guard the upcoming fixes for those dates need. Only `Date` is faked and it
  keeps moving, so timers and waits behave as before. A new test fails if either setting is removed,
  and the `react-frontend` guidance explains how to write date tests under it (#643).

## [0.28.6] - 2026-11-04

### Fixed

- The `dotnet-api` guidance's worked example of a feature file now matches the file it names,
  `Features/Import/ConfirmMatches.cs`. It showed a `HandleAsync` method where the code has `Handle`,
  so a handler copied from it would not implement `ICommandHandler`, and its command key, result
  record and handler constructor were all out of date. The note beneath it also described a
  result-less `ICommand` that does not exist; it now says every command declares
  `ICommand<TResult>`. The example is marked as abridged, so a reader knows which file to check
  (#679).

## [0.28.5] - 2026-11-03

### Fixed

- The Stripe sandbox run's `start` now tells the maintainer that Stripe's payout can take up to a
  week or more, not "a few hours to a few days", and that running `resume` too early does no harm.
  That is the wait the payment-simulation runbook records, and the runbook's own overview of the run
  now says the same. A test pins the message and fails if either it or the runbook's "How long"
  paragraph changes on its own, so the two cannot drift apart again (#687).

## [0.28.4] - 2026-11-03

### Fixed

- The Stripe sandbox run's own tests now run in continuous integration. CI names each script test
  file in a step, and this one was named in none, so a change that broke it could merge with every
  check green. A new guard fails, naming the file, when a `scripts/*.test.mjs` is named in no
  workflow and no `web/package.json` script, so the next new test file cannot be missed the same way
  (#692).

## [0.28.3] - 2026-11-03

### Security

- The documentation lint chain now uses `re2js` 2.8.7, which fixes a high-severity advisory
  (GHSA-gg6h-894w-4m9c: quadratic-time matching of lookbehind patterns). The latest `markdownlint`
  still asks for 2.8.6, so Dependabot could not update it, and a scoped npm override under
  `markdownlint-cli2` pins the patched release instead. This is a development dependency only;
  nothing shipped in the product changes. The override can be removed once a `markdownlint` release
  depends on 2.8.7 or later.

## [0.28.2] - 2026-11-03

### Changed

- Bumped the test dependency `CsCheck` from 5.0.0 to 5.0.1 (Dependabot).

## [0.28.1] - 2026-11-03

### Fixed

- The owner-portal leak test hides timestamps as well as IDs before it searches the responses for
  seeded free text, so a timestamp whose digits spell the four-digit bank mask no longer fails it by
  chance; a failure now quotes the text around the match (#695).
- The link check no longer fails a pull request on the two release links of the version its merge
  will mint, which do not exist until the merge: since the per-merge switch that version comes from
  `scripts/next-version.mjs`, not `VERSION`.

## [0.28.0] - 2026-11-03

### Changed

- **Every merge to `main` now gets its own changelog section.** A pull request names the version
  its merge will mint in a dated section, and the required changelog check fails it otherwise;
  Dependabot's merges are backfilled by the next pull request. Until now a section was cut only at a
  deliberate major or minor bump. The `skip-changelog` label no longer exempts a pull request. This
  section collects the changes merged since 0.27.0 (ADR-057).

- **The Stripe sandbox adapter now talks to Stripe at API version `2026-10-28.endive`.** Stripe.net
  moved to 53.1.0 together with a fresh recording from a sandbox. Nothing the adapter reads changed.
  The test suite now fails if the pinned version has no recording, or if an earlier recording holds
  a field the newest one has lost. This affects only the development fixture.

### Fixed

- **A bank statement row with no amount is now a row error, not a 0.00 line.** A row whose amount was
  empty, blank or cut off by a short row, or a debit/credit row with neither side filled in, used to
  import at 0.00 with no warning, ready to be matched and confirmed. Such a row now counts among the
  import's row errors and is not stored, and the other rows still import. A row with one side of a
  debit/credit pair, and a stated `0.00`, import as before.

- **A bank statement import now says which rows it left out and why.** Its preview used to show only
  a count of row errors. It now lists each of those rows with the line it starts on in the file and
  the reason, and says to correct the file and import it again. In the import response, each error
  now carries `lineNumber`, which counts the header and blank lines, in place of `rowNumber`, which
  counted only data rows.

- **Uploading a bank statement again now brings back lines nobody confirmed.** An import stores its
  lines before the preview appears, so cancelling there, or a preview that failed to load, left those
  lines with no way to be confirmed: another upload skipped them as duplicates and its preview left
  them out. That upload now offers them for review, and the preview counts them separately as lines
  from an earlier import not yet confirmed; the import response carries this count as `broughtBack`.
  A line already confirmed, even as unmatched, is still skipped. A preview left open can no longer
  confirm a line that has since been confirmed or brought into a later import: the confirmation is
  refused and nothing clears, because one line of a bank statement must never clear two register
  lines.

- **The bank statement import now offers only columns it can use.** The wizard used to read the
  file's first line itself, so it could offer a column name the import then refused, and could not
  offer a quoted name holding a comma, such as `"Amount, USD"`. It now asks the server, through the
  new `POST /api/banking/imports/headers`, which reads the file the way the import does and stores
  nothing, so every column offered maps. The wizard shows while it reads the file, says when the read
  failed, and says when the file has no column names. A line of only spaces before the header row is
  now skipped like an empty one, and row errors still name the right line in the file.

## [0.27.0] - 2026-10-30

### Added

- **A property can be transferred to a new owner from its page.** The property page now offers
  Transfer ownership: choose another owner and an effective date of today or earlier. Before
  anything posts, the dialog says that the security deposits held for the property's tenants move
  to the new owner and that the current owner's equity is not settled by the transfer. Once it is
  recorded, the property names the new owner, each owner's deposits held change by what moved, and a
  notice says whether any deposits moved. A future date is refused before anything is sent. A
  backdated transfer that later deposit activity would contradict, a date no later than the
  property's previous transfer, a closed period and a reconciled bank month are each refused in the
  dialog with the reason, and nothing is recorded. Until now a sale could be recorded only by calling
  the API.

### Fixed

- **A refused ownership transfer now says why.** The refusals for a transfer to the current owner,
  to an owner that does not exist, dated no later than the previous transfer, reusing another
  transfer's reference, or backdated across later deposit activity reached the client with no reason
  in the response. Each now carries its message.

## [0.26.0] - 2026-10-30

### Added

- **An administrator can unlock a reconciled month from its reconciliation history.** On Banking, a
  finalized month in the reconciliation history now offers Unlock to an administrator, and never to
  staff. Unlocking asks for a reason, which the audit log keeps with the administrator's name, and a
  refusal is shown in the dialog without losing what was typed. The month then reads Reopened, and
  postings dated into it land on that account again until it is finalized again. Reconcile-in-place
  finalizes only the current month, so a past month that is unlocked cannot yet be finalized again
  from a screen.

- **A development host in Stripe sandbox mode can be pointed at a local stand-in for Stripe.** The
  new setting `Payments:Stripe:ApiBase` takes a loopback `http` address with a port and nothing else,
  and only together with one fixed stand-in key that Stripe never issues. That key is refused without
  the address, so a key of Stripe's is never sent to a stand-in and the stand-in's key is never sent
  to Stripe. Every other mode refuses the setting at startup. It exists so that the sandbox screens
  can be tested in a browser with no call to Stripe. Nothing changes for a host that does not set
  it.

- **Staff can review processor payouts, and an administrator can set online payment fees.** In the
  development payment fixture, Operations lists each payout with its status, the reason it waits and
  its lines; an administrator posts a waiting payout with one action or closes it with a note.
  Settings gains the convenience-fee rule for card and bank-debit payments. Neither appears for an
  organization with no online payments.

- **A processor payout reconciles as one statement line.** A payout is one deposit at the bank and
  several lines in the bank register. A statement import now matches the deposit to the whole payout
  and clears all of its lines together; it never matches one of them by itself. Ticking or unticking
  one line of a payout in the register does the same to the rest. Payouts exist only in the
  development payment fixture.

- **A late-fee run flags a tenant whose payment is on its way to the bank.** A tenant who has paid
  online still shows as owing until the bank receives the money. The late-fee preview now marks that
  tenant "Payment in transit", with what they paid and when, and "select all" skips them; staff can
  still tick the row, and the fee is the same either way. In the development payment fixture, the
  tenant also sees their total in transit beside their balance, and staff see the organization's.

- **The payment simulation settles payouts, not only single payments.** In the development payment
  fixture, one payout can cover several tenant payments, and the processor's fee can differ from the
  fee quoted to the tenant. Each tenant is credited what they paid toward their ledger; a difference
  in the fee comes out of, or goes into, the management fees held in the trust account, and never
  touches an owner or a tenant. A payout posts completely or not at all, and one that cannot post says
  why. A payout that contains a returned payment waits for an administrator. Payouts are driven from
  the command line or a signed callback.

- **A simulated payment quotes its convenience fee before the tenant confirms.** In the development
  payment fixture, the tenant chooses card or bank debit and sees the fee and the total charged before
  submitting. The fee comes from the organization's rule for that method, which an administrator sets;
  with no rule the fee is zero, as before. The tenant's ledger is credited the amount they chose to
  pay and never the fee. If the rule changes between the quote and the confirmation, the request is
  refused and the new fee is shown. A payment whose processor fee is not the quoted fee is held for
  review.

- **Staff can see the unmatched simulated payment notifications, not only count them.** In the
  development payment fixture, Operations lists each notification that no payment has answered for in
  more than ten minutes: when it arrived, its kind, amount, provider reference and age. The list is
  read-only and shows nothing that identifies the bank or the account.

- **Maintainers can probe a Stripe sandbox for the facts the payment adapter depends on.** A
  standalone script makes test charges on a sandbox connected account, records what Stripe sends
  outside the repository and writes its findings. It accepts only a test-mode key and stops at the
  first live-mode object. A scrub step prepares recorded payloads for the repository with every
  identifier replaced, and a test fails on a committed payload that still holds a real one. The
  application itself still has no Stripe client. ADR-054 proposes the adapter this informs.

- **A sandbox payment follows Stripe's own events.** A host in the `StripeSandbox` mode accepts
  Stripe's signed deliveries. A payment Stripe reports as succeeded shows its paid date and goes on
  waiting for the bank; one Stripe reports as failed, such as a declined card, ends as failed instead
  of waiting. Nothing reaches a ledger from an event. A delivery is checked against Stripe's signature
  before anything in it is read; one that is unsigned, stale, altered or marked as live is refused; one
  for a connected account or a fixture that is not this host's is acknowledged and dropped without
  opening any organization. A sandbox host now needs the webhook signing secret that `stripe listen`
  prints, and does not start without it.

- **A sandbox payment whose Stripe event never arrived is recovered.** The Stripe CLI's forwarding
  does not send a missed event again, and a payment used to wait in Processing for ever. While a
  payment waits for its outcome, the payment worker now asks Stripe every five minutes for the
  account's events since the oldest such payment was created, and reads them as if they had been
  delivered; a restarted host asks at once. A payment still without an outcome seven days after it
  was created goes to review as `outcome_overdue`, where an administrator can close it. It does not
  return to Processing: a late failure ends it as failed, and a late success sets its paid date and
  leaves it in review. The seven-day rule applies to the payment simulation too, so a simulated
  payment left that long without a success goes to review. Nothing reaches a ledger from any of this.

- **A sandbox payout waits for the bank, then posts whole or not at all.** A sandbox host now reads
  Stripe's payout events. A payout Stripe marks paid is stored with Stripe's own list of what it
  covers and held; it posts nothing. A new fixture-only command, `payment-simulation bank`, supplies
  the bank's amount and date. An amount equal to Stripe's net posts every payment in the payout, or
  none; any other amount sends the payout to review. A payout holding a returned ACH debit waits for
  an administrator, and the dispute's own fee comes from held PM fees. A payout holding a card
  dispute, a refund, a failed debit, a line Stripe names in a way LeaseBook does not know, or a charge
  that is not this fixture's goes to review and never posts. A payout Stripe later reports as failed
  goes to review, and nothing is reversed by itself. No screen changes yet: staff see a held payout
  by its raw status.

- **The screens say what a sandbox payment is, and a held payout reads "Waiting for the bank".** In a
  host running the `StripeSandbox` mode, the tenant and staff payment screens say "Test payment — no
  real money moves" where the simulation says "Simulation". A payout Stripe has paid and no bank has
  confirmed reads "Waiting for the bank", with Stripe's amount and no bank amount or date. The
  Payouts list words a bank amount that differs and a payout the processor reports as failed, names
  a card dispute, a refund and a failed bank debit, and shows when a payout failed. A tenant whose
  sandbox payment is in review is told the property manager is checking it, and never sees a reason
  code. The simulation's screens are unchanged.

- **A sandbox payment that is disputed or refunded goes to review.** A sandbox host now reads Stripe's
  dispute events and its refund event. A disputed ACH debit becomes a returned payment, a disputed
  card payment a dispute, and a refund a refund; each sends the payment to review on Operations, where
  an administrator can close it. None can be posted, and nothing reaches a ledger: Stripe's word
  about a dispute is not bank evidence. To learn whose payment a dispute is about, the host asks
  Stripe for that payment and its charge, sending identifiers only. The catch-up sweep now runs every
  five minutes whether or not a payment is waiting, so a dispute or refund that was never delivered
  is found too; a restarted host reads back 29 days.

- **A fixture payment can be collected through a Stripe sandbox.** A Development host configured for
  `StripeSandbox` now starts, and a fixture tenant's card or bank-debit payment is charged on the
  fixture's connected account in the sandbox, as a test payment with no real money. Stripe is sent the
  amount, a test payment method and two identifiers of LeaseBook's own, and nothing that identifies a
  tenant. The payment is accepted and then waits: Stripe's events and payouts are not read yet, so
  nothing reaches a ledger. A payment whose result is unknown is found again by listing the account's
  payments and is never charged twice; one too old to repeat safely goes to review. Startup refuses a
  key that is not the platform's test key, a connected account that does not pay its own fees, and a
  payment method that is not one of Stripe's test methods. `scripts/payment-fixture.ps1` creates the
  sandbox fixture in its own database beside the simulation fixture.

### Changed

- **An empty `Unreleased` section reads "No unreleased changes.", and `ship` runs the web unit
  tests.** The shared skills now supply the empty-section line and the release commit messages as
  defaults, so `docs/agents/releases.md` no longer sets them. The changelog check on a release cut
  ignores the new line, as it ignored `_Nothing yet._`. Before it pushes a change under `web/`,
  `ship` runs the web unit suite that the required **Web** check runs.

- **The agent workflow skills install from a shared repository.** `ship`, `end-session`,
  `handoff`, `lets-go` and `docs-updater` now come from `jwh3times/skills` instead of being
  maintained here; what they need to know about LeaseBook lives in settings files under
  `docs/agents/`, which each skill proposes on its first run. The docs gate reads its list of
  documents from the `Doc map` in `docs/agents/docs.md` and fails if the map is missing, and the
  required human-action rules live in `docs/agents/human-follow-up.md`. `/handoff` and `/lets-go`
  read how the Handoffs folder reaches each machine from `~/.config/handoffs/config`. CI also
  rejects agent and skill sources that would read wrongly from their mirrored copies.

- **A sandbox journal entry says it came from the Stripe sandbox.** A receipt posted from sandbox
  evidence is described as "Stripe sandbox tenant payment", and its reversal and return note follow.
  Nothing else in the posting differs from the simulation's, whose descriptions are unchanged.

- **A Stripe notice that could not be read is refused so that Stripe sends it again.** When Stripe
  could not be asked about a dispute or a paid payout, the delivery answered 500 and was logged as an
  unhandled error. It now answers 503 with the code `payment_callback_deferred` and is logged as
  event `4608` at Warning. Payment log messages no longer say "Simulated" in either mode; their event
  ids are unchanged. A sandbox delivery that is not this host's is logged at Debug.

- **A payout in review is checked again only when an administrator posts it.** Before, the same
  payout evidence arriving a second time checked the payout again and could post it once the cause
  had cleared, with nobody acting. This applies to the payment simulation too. A payout also no
  longer settles a payment that holds a failure, return, refund, dispute or conflict not yet judged,
  and a return in a payout posts only for a payment whose review a returned ACH debit raised.

- **Contradictory payment facts go to review.** A payment a processor reports as both failed and
  succeeded now goes to review as conflicting evidence, in the payment simulation as well; before, it
  stayed failed with a paid date. In a sandbox host, an event for one of its payments in a currency
  other than US dollars is kept and sends the payment to review, where it used to be refused.

- **The Stripe sandbox probe records a card dispute and refunds.** It now makes a disputed card
  payment and two card payments that it then refunds, one in full and one in part, so that the events
  Stripe sends for each are recorded. The application itself still never refunds. A run on 2026-10-09
  recorded those payloads and the sandbox's first automatic payout, and ADR-054 now answers the
  payout questions it had left open: the sandbox pays out by itself, reports the payout's
  reconciliation as complete, and lists what the payout covers to the cent.

- **The Stripe sandbox probe records the events Stripe sends about a payout.** Its `payouts` step now
  also asks for them. The four events of the sandbox's first payout are recorded, for the work that
  reads payouts to replay.

- **The payment processor seam is ready for a second processor.** Nothing changes in the development
  payment fixture. Internally, a request to a processor now names the amount to charge, its currency
  and the payment method, and a processor's notice is first proved authentic and only then read. A
  notice that is authentic but meant for another account is acknowledged and dropped instead of
  being refused, so a real processor would not keep resending it.

- **A Stripe sandbox payment mode is recognised and guarded.** `Payments:Mode` accepts `StripeSandbox`
  beside `Disabled` and `Simulation`. It is admitted only in Development, with a Stripe test-mode key
  and each payment fixture bound to its own connected account; a live key is refused by its prefix.
  Nothing changes for a host in another mode.

- **Payment settings nobody defined are refused at any depth.** A setting under `Payments` is now
  known by its whole path, and the refusal names the path. A fixture manifest that holds provider
  credentials is refused. An existing fixture manifest is unaffected.

### Fixed

- **The locked-month message offers only what its reader can do.** A posting dated into a reconciled
  month was refused with advice to "unlock the reconciliation first", which no screen could do. An
  administrator is now pointed to the reconciliation history on Banking, and staff are told to post
  into the open month or ask an administrator to unlock it.

- **Tab no longer leaves an open dialog.** The dialogs declared themselves modal, but Tab moved on to
  the page behind them. In every dialog, Tab and Shift+Tab now wrap at either end, and focus left on
  the page comes back into the dialog.

- **A tenant credit can no longer exceed what the tenant owes, unless an administrator allows it.**
  A credit larger than the tenant's open charges left them owing less than nothing, with no money
  held behind it, and anyone who could post to the ledger could issue one. A credit above what the
  tenant owes is now refused and posts nothing, as an application of a deposit or a prepayment
  already is. The ledger's credit form shows what the tenant owes, and staff see why a larger
  credit can't post before they submit. An administrator can confirm the larger credit, and is told
  it leaves the tenant a credit balance; the entry is marked as an allowed excess, and its audit
  trail names who allowed it. No existing figure changes.

- **A bank statement import no longer reads a missing column as 0.00.** When a column mapping named
  a column the file did not have, such as a saved mapping from another export of the same bank, every
  row imported with an empty value, so a missing amount column brought in each line at 0.00 with no
  error. The import is now refused before anything is stored, naming each missing column. The import
  wizard fills a saved mapping only with the columns the file has, says which are missing, and offers
  the preview once each is chosen from the file. A header that differs from the mapping only in
  letter case counts as missing; spaces around a header do not.

- **A migration import reports a badly quoted row instead of failing or guessing.** An onboarding
  CSV row with broken quoting, such as a stray quote inside a value, is now skipped and listed as a row
  error with its row number and what is wrong, and the rest of the file imports. Before, some such
  files failed the whole import with a server error, and others imported a value pieced together from
  the broken quotes, so `"1"2` could read as 12.

- **Reconciliation history and the payment panel show the viewer's date, not the UTC date.** A
  reconciliation finalized at 9 pm Eastern on 12 October read "Finalized 2026-10-13", and a payment
  paid in the evening read "Paid on" the next day. Both now show the date in the viewer's time zone,
  in the same `YYYY-MM-DD` form as the ledgers.

- **An onboarding step's accessible name now matches what it shows.** Each step button in the
  onboarding checklist was announced as "Go to step N: <label>", which left out the description shown
  under the current step (WCAG 2.5.3 Label in Name). The button is now named by its visible text, and
  the list still gives the step's position.

- **A bank fee or interest adjustment that names a destination account is refused.** Only a transfer
  moves money to a second account, and the destination on a fee or interest was silently dropped. A
  transfer with no destination now says "A transfer requires a destination bank account." in every
  case, instead of a generic field message when the destination was missing.

- **A payout that failed after it posted no longer reads "nothing posted".** The Payouts list now
  says "posted, nothing reversed" for a payout in review or closed that had posted.

- **Post payout is no longer offered for a payout the processor's own lines rule out.** A payout held
  as an unsupported settlement, such as one carrying a refund, offered **Post payout**, and the server
  refused it every time. It can now only be closed.

- **Post payout is offered only for a payout a later post could still settle.** A payout whose lines
  do not tie to the bank amount, one with no lines, and one naming a payment made for another bank
  offered **Post payout**, though nothing about them can change and every post was refused. The
  first now reads as untied and can only be closed; the other two read as unsupported and as
  conflicting evidence. A payout naming a payment not yet recorded still offers it.

- **A payout carrying a payment and its own return gets one reason, whichever line comes first.** It
  went to review as conflicting evidence or as an unsupported settlement depending on the order of its
  lines. It is now conflicting evidence when the payment already has a receipt and an unsupported
  settlement otherwise, and neither offers **Post payout**.

- **A processor's payment reference is read only within its own account.** The payment engine and
  the staff payment and payout lists matched a reference across every processor account in the
  organization, so the same reference under two accounts could wake, judge or show the wrong payment,
  and could break the payout list. A notice in one payment mode is also no longer dropped as a
  duplicate of another mode's notice with the same event id. Payments exist only in the development
  payment fixture.

- **Closing a payout that posted nothing sends its payments to staff review.** Its payments stayed
  "on its way to the bank" for good, in the tenant's portal and in funds in transit, though the payout
  would never bring them. Each one still waiting now goes to review under the reason `payout_closed`,
  and the tenant reads that their property manager is checking it. A later bank credit for it no
  longer posts a receipt by itself; a person decides it. Payments exist only in the development
  payment fixture.

- **Post return is offered only when it can be posted.** Staff were offered **Post return** on a
  refund, a card dispute, a partial return and conflicting evidence, and the server then refused it.

- **Check alignment and MICR fields are ready as soon as their saved values load.** The offset fields
  in the check print settings and in a bank account's MICR details appeared empty and disabled for a
  moment after their values had loaded, and only then filled in. They now show the saved values at
  once, and a field nothing has been typed into follows the saved value. What is typed is still never
  overwritten. This also ends an intermittent failure of the web tests, which could reach a field in
  that moment.

- **A payment in review stays in review when a retry fails.** When a late notice arrived for a payment
  that was in review, or whose review had been closed, and the attempt to read it failed for a
  passing technical reason, the payment lost its review reason and returned to Processing. In the
  payment simulation, bank evidence arriving then could record a receipt for a payment a person had
  not released. Such a payment now keeps its status and reason whatever fails, and the attempt is
  repeated on the usual schedule.

- **A payment fact delivered as its charge completes is no longer left unread.** A notice about a
  payment and the worker's own completion of that payment could pass each other: the notice was
  stored, and nothing was left to act on it. Both now wait their turn on the payment's processor
  reference. This applies to the payment simulation as well, where the overlap was unlikely.

- **The Stripe sandbox probe works against a real sandbox.** Its first run made no charge: Stripe now
  refuses the parameter the probe used to name a payment method, and the Stripe CLI now refuses to
  forward webhooks unless told which. The probe confirms a charge the way Stripe accepts, waits a few
  seconds for a card payment's fee, which does not exist when the payment succeeds, and says so when
  the webhook forwarder stops. It also stops when given a key that belongs to the connected account
  and not to the platform. The first recorded payloads are committed, scrubbed, and ADR-054 records
  what the sandbox answered; the payout facts are still open.

- **Saving one Settings card no longer discards unsaved edits in the others.** Each card on the
  Settings page reset itself whenever the organization's settings changed, and saving any card
  changes them. An edit typed into one card and not yet saved was lost when another card was saved,
  with no notice. A card now keeps what was typed into it until that card is saved, and a card with
  nothing typed still follows the stored values.

## [0.25.0] - 2026-10-04

### Added

- **A returned simulated payment can be posted or closed.** In the development payment fixture, a
  payment the bank returns after its receipt posted used to wait in review with no action. An
  administrator can now post a full return from Operations: the receipt is reversed on the bank's
  return date and the tenant owes the amount again. The return is refused, with the reason shown, when
  the money has since been used: prepaid credit applied, the owner paid out, or the date in a locked
  period. Partial returns, refunds and disputes are never posted. Any review can instead be closed
  with a required note once staff have corrected the ledger by hand; closing posts nothing, and later
  evidence reopens it. Nothing posts on the bank's notice alone, and no returned-payment fee is
  charged.

## [0.24.0] - 2026-10-02

### Added

- **Bank accounts can hold their MICR details for checks on blank stock.** In a bank account's check
  print settings, an administrator can record the routing number, the On-Us field as the bank's MICR
  specification sheet prints it, whether the account's checks use pre-printed or blank stock, and how
  far to move the MICR line. The routing number's check digit is verified. Both numbers are encrypted,
  every screen shows only their last four digits, staff see them read-only, and the audit trail
  records that they changed but never what they were.
- **Refund checks print on blank stock, MICR line included.** For a bank account set to blank stock,
  LeaseBook prints the whole check: the organization's legal name and address with the words "Trust
  Account", the bank's name, the check number, and the routing number, On-Us field and check number in
  E-13B along the bottom edge, with nothing else in the MICR clear band. The alignment page becomes a
  specimen marked non-negotiable and void, carrying the account's real MICR line, for the bank's test.
  Printing is refused until the organization's legal name and the bank's name are saved, and the print
  offsets apply to pre-printed stock only. The bank must approve test checks before live use; the
  [blank-stock runbook](docs/runbooks/blank-stock-checks.md) walks through it. Checks on pre-printed
  stock print exactly as before.
- **A bank account's name, institution and mask can be corrected.** Settings → Bank accounts gains an
  Edit action for an existing account; its purpose stays fixed. A blank-stock check prints the
  institution, so an account created without one can now gain it.

### Fixed

- **Prepaid credit is applied from the bank that holds it.** Applying a tenant's prepayment to their
  charges used to draw on the operating trust account whatever account the credit was collected into,
  so one account went on reporting a prepayment for a tenant who no longer had one while another went
  negative, and the owner's income sat in an account the cash never reached. The application now draws
  on the account holding the credit, as a refund check does. When the credit is split across accounts,
  the Apply dialog lists them with what each holds and asks which one to use; an account that holds
  less than the amount is refused. The nightly invariant sweep gains a check (I10) that flags any
  account whose held prepayment for a tenant is negative, which catches the shape in journals posted
  before this fix.
- **Every refund check on a bank account stays in reach.** Banking's refund-check list showed only the
  newest 200 checks and silently dropped the rest, so an old check that had not cleared could vanish
  from the list used to find it. The list now pages through every check with Previous and Next, its
  count is the account's true total rather than the rows on screen, and an Outstanding filter narrows
  it to the checks that have neither cleared the bank nor been voided.

## [0.23.0] - 2026-10-01

### Added

- **Refund checks for held deposits and prepaid credit.** From a tenant's ledger, staff can issue a
  refund check for a held security deposit or prepaid credit and print it on the organization's
  pre-printed check stock, with per-bank print offsets and an alignment page. The refund is drawn on
  the bank account that holds the money, never a bank chosen by hand, and posts when the check is
  issued. Each bank account's refund checks are listed on Banking as outstanding, cleared, reconciled
  or voided. A check can be voided until it clears, which restores the held funds; check numbers are
  unique per bank account and appear in the register.

### Changed

- **A refund check can no longer be voided from the ledger's generic void.** It must be voided from
  the check, which refuses a check that has already cleared the bank.

### Fixed

- **Voided ledger rows are readable.** A voided entry was shown faded, which took its text below the
  WCAG AA contrast minimum. It now stays at full contrast and is marked by its struck-through
  description and its Voided badge.

## [0.22.0] - 2026-09-30

### Added

- **Portal invitations and enrollment with a local test inbox.** Property managers can invite a
  tenant from their ledger or an owner from their detail page, replace or cancel invitations, retry
  failed test delivery and revoke access. Administrators can restrict these actions to administrators.
  Invitations expire after 72 hours and can be accepted once; existing accounts keep their password
  and MFA. Enrollment and the test inbox are available only in Development; production email delivery
  remains future work.

## [0.21.0] - 2026-09-29

### Security

- **The database now enforces what each portal user may see, not only the application.** Every
  organization-scoped table carries a row-level policy that confines a tenant-portal or owner-portal
  session to the rows granted to it, derived from its active access link, and denies everything else
  by default, including any table added later. A query that forgets its owner or tenant filter now
  returns nothing instead of the organization's data. Portal sessions cannot update or delete rows,
  and can insert only the payment request and audit records their own actions create. Staff and
  background work are unaffected within their organization. A session that holds a portal role
  together with a staff role sees nothing.

### Changed

- **Direct database sessions must declare a persona.** A psql or pgAdmin session connecting as the
  application or read-only role must set `app.persona` (usually `staff`) as well as `app.org_id`, or
  every organization-scoped table returns no rows. The restore verification script already does.

## [0.20.0] - 2026-09-29

### Added

- **Staff can keep an internal note on a ledger entry that owners never see.** Payments, charges,
  credits, deposits, prepayments, their applications and bank adjustments accept an optional internal
  note beside the description. The note shows on the tenant ledger and its CSV, the bank register (whose
  search also finds it), the trust-ledger report, the compliance pack and the staff statement view. It
  never appears on an owner statement (PDF, CSV or issued copy) or in either portal. A note is saved
  with the entry and cannot be edited afterwards.

### Changed

- **A void's reason is now staff-only.** The reason is kept as the reversal's internal note, and the
  owner statement shows the reversal as `Void — {original description}`: that a correction happened,
  and to what, but not why. Voids recorded earlier keep their `VOID: {reason}` text; posted entries and
  issued statements are never rewritten.
- **The ledger API's `memo` field is now `description`**, and it is documented as owner-facing text.
  The bank-adjustment request is renamed the same way. A request that still sends `memo` is rejected
  rather than posted without its text.
- **A request the API cannot read now gets a coded error.** Malformed JSON or a value of the wrong kind
  returns a 400 with an error code and a reference to quote, as does an unknown field on the renamed
  ledger requests. Outside development it
  used to be a bare 400 with no body.

## [0.19.0] - 2026-09-29

### Added

- **Property owners can sign in to a read-only owner portal.** An owner sees the balance held for them
  in trust on the organization's accounting basis (tenant security deposits are excluded, since they
  are not the owner's money), their disbursement history, dated activity by property, and every
  statement their manager has issued to them, downloadable as the issued PDF. Statements are never
  re-rendered for the portal. Owners reach only their own records: another owner's data in the same
  organization, any other organization's data, and staff and tenant-portal pages are all refused,
  and a revoked owner link takes effect on the next request. The owner role is exclusive of staff and
  tenant roles. A statement whose stored document is missing shows a deliberate "unavailable" message
  rather than an error. Owner accounts exist only in the non-production portal fixture; production
  owner invitation and enrollment are not included.

## [0.18.0] - 2026-09-27

### Added

- **Residents can submit one-time simulated payments in an isolated development fixture.** The
  portal shows durable processing status and a payment reference across reloads. A receipt reaches
  the real tenant ledger only after separate, complete, fee-free simulated bank evidence; processor
  success and payout progress leave the ledger unchanged. Duplicate requests, callbacks and worker
  recovery retain the same operation and cannot create a second receipt. Staff can review exceptions
  and administrators can retry technical failures. Late returns preserve the original receipt for
  review. Dedicated fixture setup and reset commands keep ordinary organizations and golden data
  separate; production simulation and live provider configuration are refused.

- **Simulated payment design is ready for implementation review.** A proposed lifecycle specification
  separates processor progress from bank-evidenced receipt posting, defines durable retries and
  fixture isolation, and records fee and return cases that require further policy decisions.
  Stripe source research and executable accounting examples support the design; this adds no
  payment-processing capability.

## [0.17.0] - 2026-09-26

### Added

- **Residents can sign in to their own rent ledger.** The tenant portal shows charges, payments,
  credits, running balances, and voids with their reversals, alongside account security and sign-out.
  Explicit resident access links are checked on every request, so revocation takes effect with an
  existing session. Residents cannot open staff pages or another resident's ledger, and the portal
  omits internal notes, identifiers, owner information, and bank details. A separate development
  fixture demonstrates three resident accounts across two organizations. Online payments and
  production enrollment remain outside this slice.

- **LeaseBook now has a browser and application icon.** Tabs, bookmarks, and pinned sites show the
  mark instead of a blank page icon, and a web app manifest supplies the name, theme color, and
  icons a browser uses when the app is added to a phone home screen or a desktop. Browser-chrome
  sizes use a tighter crop than the home-screen icons, which stay padded so platforms can mask them
  into their own tile shape.

- **The ⌘K palette now offers a result's other actions, not just opening it.** The list leads with
  the best match, then that match's remaining actions — "Record payment → Jasmine Carter", "Owner
  statement · Hargrove Family Trust" — then the rest of the matches grouped by type. Enter still
  opens the record, so an action is one arrow key away, and choosing one remembers the record under
  Recent rather than the action. A payment started this way now reports the interactions the whole
  flow really took instead of only its last two steps, so its click budget describes what the
  operator did.

### Changed

- **Database writes no longer maintain three redundant foreign-key indexes.** Organization-scoped
  composite indexes now serve reconciliation and statement-import relationships on their own,
  preserving the same indexed read plans while avoiding duplicate index updates as those tables
  grow.

- **The sign-out button now says what it does: "Sign out everywhere."** Signing out ends your
  session on every device, not only the one in front of you. The button was labelled just "Sign
  out", so an operator signed in on a phone and a laptop lost both without warning. Hovering it
  explains the same in a sentence.

- **"Deliver to owner" now works, and sends only to the owner's email address on file.** The button
  on an owner statement was refused by the server and issued nothing. It now issues the statement to
  the address on the owner's record — the request names no recipient, so a statement cannot be sent
  anywhere else. An owner with no address on file gets a message saying to add one to the owner's
  record first. Demo and scenario owners now have addresses on reserved example domains; a local
  database seeded before this change needs a reset and reseed before delivery works there.

- **Signing out now ends your session on every device, and a sign-in lasts at most 12 hours.**
  Choosing sign out previously ended it only in the browser you were using. It now signs the account
  out everywhere it is open, which takes effect on the other device's next request — so an operator
  who signed in on a shared or unattended machine can end that session from the one in front of them.
  Separately, a session now expires 12 hours after sign-in however busy it is; it previously renewed
  indefinitely as long as the tab stayed active. Signing in again is all that is needed, and changing
  a password or enrolling in MFA no longer extends the 12 hours.

- **`/handoff` and `/lets-go` now work on a machine without the Proton Drive desktop client.** Where
  the `proton-drive` CLI is installed instead, `HANDOFFS_DIR` names a local mirror that the skills
  pull the map (and the named handoff document) into and push back from, so a handoff written on one
  machine reaches the other without a sync client.

- **Choosing a unit in the ⌘K palette now opens the property it belongs to.** It previously landed
  on the properties list, leaving the operator to find the building themselves — units have no page
  of their own, so their property's detail page is where they are actually shown. Search results also
  break ties on a stable key, so two units with the same label no longer swap places between
  identical searches.

### Fixed

- **Bulk runs no longer keep a selection made against amounts that changed.** When a late-fee or
  owner disbursement run is refused because settings changed after the preview loaded, the preview
  reloads with the recalculated amounts; the boxes ticked against the old amounts used to stay
  ticked, so one more click would have posted the new amounts unreviewed. The selection now clears,
  and a notice explains that the amounts were recalculated. A run's error message also no longer
  lingers after switching to another period.
- **Bulk-run interaction telemetry now measures.** Rent, late-fee, and disbursement runs reported a
  fixed "two interactions, within budget" on every run. They now report how many interactions the run
  really took, counted only for runs that posted, and claim no budget, since none is defined for
  bulk runs.

- **Every rejected request now appears in the application log.** Sign-in and a few other requests
  that are checked outside the main request pipeline returned their "invalid input" answer without
  logging it, so the diagnostics runbook's validation-rejection event under-counted them. They now
  log the same event, with the number of fields at fault and never what was typed.

- **Disbursement previews no longer appear runnable when no operating trust account exists.** A
  preview with owner targets now reports the same missing-bank configuration error that confirmation
  would, before an operator reviews or selects rows. Preview and confirmation also derive owner
  eligibility and amounts from one decision, preventing their exclusion rules from drifting apart.
- **Owner statement PDFs now show the fiduciary panel's pass and fail marks.** The tick and warning
  marks beside each integrity check previously came out blank in generated statements, leaving the
  panel to signal its result through color alone. They are now drawn directly rather than typed as
  text, so they match the marks on screen and no longer depend on which fonts the machine
  generating the statement happens to have. A statement that cannot render a character now fails
  loudly instead of quietly printing a gap.
- **Choosing a bank account in the ⌘K palette now opens that account's register.** It previously
  landed on Settings, and Banking always opened the first account. The Banking page now keeps the
  selected account in its address (`/banking?account=…`), so a palette jump, a refresh, or a copied
  link opens the same register, and switching accounts leaves any in-progress reconcile selection
  behind rather than carrying it to the other account. Switching accounts while a reconciliation is
  still finalizing now refreshes the account that was finalized, instead of briefly showing its
  cleared items as uncleared.
- **A screen reader now announces which ⌘K palette row is selected.** Moving through results with the
  arrow keys changed only a visual highlight, so anyone not looking at the screen had no way to know
  what Enter would do — which matters more now that the list mixes records with actions like "Record
  payment". The selected row is announced as it changes and is kept scrolled into view, and each
  group of results is announced with its heading instead of the heading floating loose in the list.
- **The ⌘K palette and every dialog now have a background.** Both were transparent, so their contents
  sat directly on the dimmed page behind them — in the palette, the "Top result" and "Actions"
  headings were very nearly invisible. Error text and the dashboard's alert marker also follow the
  theme now instead of staying a fixed shade of red in dark mode.
- **Sign-in would have failed outright the first time the app ran behind a TLS-terminating load
  balancer.** The endpoint that issues the cross-site request forgery token refused to run whenever
  the server could not itself see HTTPS, returning a server error and leaving the login page with no
  token to submit. The token endpoint no longer makes that demand; the cookie's `Secure` flag is
  applied on the way out instead.

### Security

- **Production migrations now verify the database server before using the schema-owner credential.**
  The one-shot migration job refuses missing or non-verifying TLS settings before the EF bundle
  starts, while local disposable-database migrations remain unchanged.

- **Cookie security now fails the build if a future writer can bypass the application-wide policy.**
  The response-cookie policy runs before every other application middleware, and architecture tests
  pin that order, inventory the one reviewed hand-written cookie, and reject direct `Set-Cookie`
  headers. Adding another cookie path now requires an explicit security review instead of relying on
  a comment beside the middleware registration.

- **CSV imports now have an explicit size limit.** Bank statements, and the entity and opening
  balance files used during onboarding, are refused above 5 MB with a message that says so — far
  more than a full portfolio's export or years of statement lines. Much larger uploads are refused
  before the server reads them.

- **The local development stack is reachable only from the machine running it.** Docker Compose now
  publishes the database, pgAdmin, and the app on the loopback address instead of every network
  interface, so nobody else on a shared network can reach the local database or pgAdmin, which runs
  without a login. To try the app from a phone, `LEASEBOOK_APP_BIND=0.0.0.0` opens the app alone.

- **The application tells anonymous callers less about itself.** The public health check answers
  only whether the app is up, without a version number, and the readiness check answers only ready or
  not ready; which of its conditions is failing is written to the application log, where an operator
  reads it. Responses no longer name the web server software, and every response now tells browsers
  not to share the app's windows or resources with other sites. Outside local development the
  content security policy also tells browsers to load everything over HTTPS.

- **Click-budget telemetry now accepts only the flows the product actually measures.** The endpoint
  the app uses to report how many interactions a budgeted task took takes one of a fixed set of task
  names and a non-negative count, and rejects anything else. The app's own reports are checked
  against the same list when it is built, so a newly measured flow cannot be silently dropped.

- **Database connections must now prove the database is the real one, not just encrypt the
  traffic.** The PostgreSQL driver's default negotiates encryption and then accepts whatever
  certificate it is offered, which protects the data from being read in transit but does nothing to
  confirm what is on the other end. Connection strings must now verify the server's certificate, and
  the application refuses to start outside local development if one does not. The deployment
  pipeline checks the same thing before it applies a schema change, because that connection carries
  the most privileged credential over the least controlled network path.

- **The build pipeline now runs only the exact third-party code it was reviewed against.** Every
  GitHub Action the project uses is identified by an immutable commit, and every container base
  image by an immutable digest, so a moved tag upstream can no longer change what runs with access
  to this repository. The one job that deliberately installs the newest version of an external code
  generator — the weekly probe that checks whether an upstream fix has landed — now runs with no
  write access at all, and a second job that runs nothing but a GitHub command is the only one able
  to file the resulting issue. The database migration image also runs as an unprivileged user rather
  than as root.

- **The database now enforces that a record cannot reference another organization's record.** Links
  between records — a unit to its property, a statement line to its import, a journal line to its
  account — were checked only for the referenced record existing, because the database's own
  integrity checks run outside the per-organization isolation rules that every query is subject to.
  Fourteen such links across the product now carry the organization on both sides, so the isolation
  that always governed reads is now also a property of how records are stored. Nothing about how the
  application behaves changes; a test walks the schema and fails the build if a future link is added
  without it.

- **Every cookie the application sets now carries `Secure` outside local development, whatever
  scheme the server itself observes.** Where TLS ends at a load balancer, the application is reached
  over plain HTTP even though the browser used HTTPS, so a cookie that decided the flag from the
  request's own scheme could have been sent without it. The flag is now decided by the environment
  and applied once for every cookie on its way out, which also covers the short-lived cookie that
  links the password step to the code step during two-factor sign-in — one the application never
  configured itself. Local development is unchanged, because `http://localhost` cannot deliver a
  `Secure` cookie at all.

## [0.16.0] - 2026-09-14

### Added

- **Bulk-run previews now warn when confirmation would change a period whose owner statement already
  went out.** Rent, late-fee, and disbursement previews name the affected owner, accounting basis,
  statement month, and property scope before anything posts. Selective runs update the warning as
  targets are ticked without recalculating the preview, and a run affecting several owners shows a
  count with the individual statements one click away. The warning is informational and dismissible;
  the exact post-confirm check remains in place in case a statement is issued after the preview.

## [0.15.0] - 2026-09-13

### Added

- **Posting into a month whose owner statement already went out now tells you so.** Recording a
  payment, charge, credit, deposit or prepayment application, or a void — or confirming a rent,
  late-fee or disbursement run — shows a notice naming each owner whose already-issued statement the
  posting falls under, which basis and month, and the statement for the following month on which the
  change will appear as a prior-period adjustment. It appears only when that is actually true, never
  blocks the
  posting, and adds no steps: recording a payment still takes three interactions. A run with many
  affected owners shows a count, with the individual statements one click away.

## [0.14.0] - 2026-09-13

### Added

- **An owner's statements now chain, even when an earlier month is changed after its statement went
  out.** A charge or correction can legitimately be dated into a month whose statement the owner
  already has, and until now the next statement simply opened at a different figure with no
  explanation. Issuing a statement now records the ending balance it showed, and the following month's
  statement opens from that figure, lists each entry posted into the earlier month afterwards — with
  the date it applies to and the date it was actually posted — and then shows the adjusted beginning
  balance. The in-app statement, the PDF, and the CSV all show the same section, and it appears only
  when something changed.

### Changed

- **Regenerating the typed API client no longer needs a running application.** `npm run api:generate`
  used to require the backend running on port 5080, which in turn required a database — and, because
  it read the contract from that running host, it produced a client that the continuous-integration
  check then rejected, telling the developer to re-run the command that had caused the problem. The
  command now produces the contract itself and needs neither the application nor a database, and the
  CI check runs the identical step, so the two cannot disagree again.

### Fixed

- **Automated changes made by the system now appear under the Audit log's "System (automated)"
  filter.** A handful of the things the product records — provisioning a demonstration organization,
  generating a compliance pack, superseding an imported opening balance, signing off a migration —
  recorded _who_ acted but not _whether_ that was a person or an automated process. The Audit log
  page separates those two, so rows recorded that way could not be found by the filter that exists to
  find them, and an automated change could be read as having no recorded actor at all. Every such
  record now states which it was. Existing records are left as they are: for a row written before the
  product began recording this, the answer genuinely was never captured, and marking it as belonging
  to the earlier era is more honest than inventing one.

## [0.13.0] - 2026-09-12

### Added

- **Administrators can now review the audit log in the product.** Every recorded change — who made
  it, when, to which record — is on a new Audit log page, filtered by period, person, record type and
  kind of change, with one event's recorded values behind a click. It covers everything the system
  records, not only the money-touching changes the trust compliance pack exports, so questions like
  "who changed this tenant's contact details" or "what did last night's automated check touch" can be
  answered without a database. Automated changes name the process that made them. The filtered rows
  export as a spreadsheet, and taking that export is itself recorded, so a later reviewer can see who
  took a copy of the log and what they narrowed it to. Values imported verbatim from a previous system
  are marked as withheld rather than shown, and the page is available to property-manager
  administrators only.

- **Database administration tooling for the future production deployment.** A manual job provides
  transactional role bootstrap and organization-scoped restore spot-checks inside the private
  network, using a dedicated identity and credential vault. Local tests cover replay, rollback,
  permissions and password handling; live deployment verification remains pending.

- **The nightly correctness sweep now checks that every kind of owner transaction can appear on a
  statement.** If a new kind of transaction ever reaches an owner's money without being given a place
  on the owner statement, the statement refuses to render rather than quietly leaving the line out.
  That gap is now caught the same night by the sweep — and by `check-invariants` on demand — instead
  of when an owner asks for a document that will not open. No money figure changes.

### Changed

- **Deployment work is consolidated for public distribution.** One distribution checklist owns
  deployment authoring and operator follow-ups. Agent guidance defers execution until public
  distribution is elected and requires deployment evidence before completion.

- **Every screen that fails to load now says why, shows a support reference, and offers a Retry.**
  Nineteen places across the dashboard, banking, the tenant ledger, reports, settings, migration
  setup and the bulk-run screens used to answer a failed load with a fixed phrase such as "Please
  retry in a moment", discarding the server's own explanation and the reference code needed to
  report the problem. They now show the real reason, the reference, and a button that retries in
  place instead of requiring a page reload. Two related problems are fixed with them: tenant, owner
  and property screens were substituting an invented message for whatever the server actually said,
  and migration setup answered a failed load with a loading animation that never stopped. The New
  tenant, New owner and New property forms now report the server's actual reason for a rejected
  create, with its reference, instead of always advising "check the fields" — advice that was wrong
  whenever the cause was something other than the fields; the two Settings save forms likewise stop
  guessing "you may need admin rights" when the server has already said what went wrong, and the
  New bank account form and the lease late-fee overrides do the same. A page
  that fails to load because of an unexpected server fault no longer tells you "nothing was saved",
  which was never true of loading something. A detail page for a record that genuinely does not
  exist still says so, and offers no retry. Screens that loaded successfully and found
  nothing are unchanged.

- **Each correctness check now has an identifier of its own.** Two different checks were both
  reported as "I5" — the migration-clearing residual and a cash/accrual convergence assertion — so an
  operator investigating an alert could be sent to the wrong reference entry. The migration-clearing
  check is now I9, and a build-time check prevents an identifier being reused for a second meaning.
  Nothing about what is checked changes.

### Fixed

- **Signing in takes the same time whether or not an email address has an account.** A failed sign-in
  already gave the same answer for a wrong password, a locked account and an unknown address, so that
  nothing reveals who has an account. How long the answer took did not match — it was far quicker to
  say no to an address with no account — which gave the same information away by another route. Every
  failed sign-in now does the same expensive work, so the answers take comparable time.

- **An administrator blocked for not having two-factor authentication set up now gets a support
  reference like every other failure.** The message explaining the block carried no reference code,
  so it was the one failure outside sign-in that looked reportable but gave the operator nothing to
  quote. The explanation is now plain English, too, instead of instructions naming an internal web
  address.

- **A sign-in that fails now tells you whether your credentials were wrong or the attempt never
  completed, and gives you a reference to quote either way.** Taking too long over your
  authenticator code used to report "Invalid credentials" — the same answer as a genuinely wrong
  code — so the advice was to retype a code that was never the problem; the sign-in attempt had
  timed out and needed starting again, and it now says exactly that. The sign-in screen also used to
  replace every failure with its own fixed wording, so a server fault, a dropped connection and a
  mistyped password all looked identical and none carried a support reference. A failure that is not
  a rejected credential now names what actually happened, with the support reference whenever the
  server sent one — a dropped connection never reaches a server, so it explains itself instead. A
  wrong password, a wrong
  authenticator code, a wrong recovery code, a locked account and an unknown email address remain
  deliberately indistinguishable, so nothing reveals whether an email address has an account.

- **Deactivating a bank account no longer blames uncleared items for an unrelated failure.** Any
  failure to change an account's status reported that outstanding items had to be cleared first —
  true only for that one rejection, and misleading for a server error or a dropped connection, which
  also lost the support reference. Each failure now reports its own reason.

- **Search and saved bank mappings distinguish failed reads from empty results.** The command
  palette reports search errors, and statement imports explain when saved mappings are unavailable
  while keeping manual column mapping usable.

- **Settings distinguishes bank-account load failures from an empty organization.** A failed read
  now shows an explicit error instead of incorrectly saying that no bank accounts exist.

- **A session that expires while you are working now says so, instead of offering a Retry that can
  never succeed.** When a sign-in expired with the tab still open, the next screen to load reported
  that it could not load the register, the ledger or the statement — and offered a Retry that
  re-issued the same request and failed the same way, indefinitely. The real cause was that the
  session had ended. Those screens now say plainly that you have been signed out and offer a Sign in
  link in place of the Retry; a rejected save says the same and confirms that nothing was saved. A
  mistyped password or authentication code is unaffected and still reports that the email address
  or password was not accepted, without saying which.
  This covers the smaller notices too — a bank-account selector, the owner list on a property form, a
  report filter — each of which offered its own retry into the same dead end. You are not bounced to
  the sign-in screen automatically, so a bulk run you have already previewed stays on screen until
  you choose to leave it. Signed-out responses from the server now also carry the same support
  reference every other error does. Separately, a compliance pack that fails to download no longer
  claims "Nothing was saved" about a file it was never saving.

### Security

- **Signing out clears recent command-palette selections from browser storage.** Tenant and property
  identifiers no longer remain in local storage after a successful sign-out from either account
  surface.

- **Per-lease late-fee overrides no longer save invented values when the organization defaults
  cannot load.** The dialog previously filled override fields with fallbacks — day 1, no grace
  period, no fee — whenever the organization settings read failed, and saving stored those numbers
  on the lease as deliberate policy. It now reports the failure, offers a retry, and keeps saving
  disabled until the inherited defaults are actually known. The lease's own existing overrides stay
  visible throughout.

- **Recording a tenant payment and applying held funds tell an unreachable trust account apart from
  an organization that has none.** Both surfaces reported that no trust bank was configured when the
  bank list had merely failed to load, sending the operator to Settings to fix nothing. Each now
  shows the read failure with a retry and prevents posting until the accounts can be read.

- **The dashboard says when it cannot read onboarding status.** An unavailable status rendered
  identically to a fully set-up organization: no migration banner, no setup redirect, and no
  explanation. It now shows an explicit notice with a retry while the rest of the dashboard stays
  usable.

- **Owner, property, and trust-account pickers separate a failed lookup from an empty list.**
  Creating a property, choosing report filters, assembling a compliance pack, and filtering the bank
  register each used to render a failed lookup as an empty selector, an options list holding only
  "All", or filter entries labelled with a dash. Each now reports the failure with a retry, and
  keeps add-your-first-record guidance for lists that really are empty.

- **Reconciliation history no longer reports a confirmed count it has not read.** The header showed
  "0 reconciliations" while its read was still in flight or had failed.

## [0.12.0] - 2026-09-07

### Added

- **Account security is available in the app.** Administrators can enroll an authenticator, save
  single-use recovery codes, use a recovery code at login, and change their password. Security
  changes invalidate older sessions. Operator commands create the first administrator for an empty
  organization and reset MFA after independent identity verification.

- **Root-level workspace commands.** `npm run sync:main` fetches and prunes both the public and
  private checkouts, switches each clean working tree to `main`, and fast-forwards it to
  `origin/main`. Dirty or diverged repositories fail safely; a missing optional private checkout is
  skipped, and `npm run sync:main -- --skip-private` updates only the public tree. The private
  workspace restore command is now also run from the repository root as
  `npm run bootstrap:private`.

### Changed

- **Human follow-ups have a required handoff.** Agents record required human actions as private
  issues on the shared board and publish linked step-by-step wiki instructions before reporting
  completion. Shipping, session close-out, documentation review, and operator guidance enforce it.

- **AppFolio CSV imports now use one complete kind definition.** Route tokens, workflow family,
  profile provenance, header rules, and typed row binding stay together, while startup checks that
  every definition has matching host handling. Audit metadata and fallback filenames come from the
  resolved definition; case and underscore aliases remain supported, but accidental numeric aliases
  are rejected.
- **Project work is tracked in GitHub Issues rather than Markdown plan files.** Open work - the
  operator-gated deployment sequence, compliance and beta gates, deferred items with the trigger
  that promotes each one, and the remaining engineering backlog - now lives as issues on a shared
  project board instead of checkboxes in a build plan. The contributor contract, the specialist
  agents, and the session skills point there, and `docs/agents/issue-tracker.md` records how to tell
  which of the two trackers an item belongs in.
- **Host execution modes now have one lifecycle contract.** Web serving, foreground CLI tools, and
  build-time OpenAPI generation share application composition while activating only their allowed
  startup effects. CLI commands no longer build an unused HTTP pipeline or register background
  workers, and OpenAPI generation remains database-free.

### Fixed

- **Production startup uses the configured database keyring without an extra attestation flag.**
  Data Protection persistence is automatic; deployments no longer need `DataProtection__Durable`.

- **MFA enrollment rejects accounts that already have an authenticator configured**, preserving
  their existing authenticator for login.

- **Malformed optional migration values are rejected instead of becoming defaults.** A supplied but
  invalid reserve, rent, deposit, or lease date now produces a row error, while blank optional
  values retain their documented zero or null defaults and valid rows continue importing.
- **Empty report results now keep their column headers.** Generic report previews and CSV exports use
  the same declared column definition, so a report with no matching rows still describes its shape
  and the two output paths cannot silently drift apart.

## [0.11.0] - 2026-09-02

### Added

- **One-command private workspace restore for authorized maintainers.** `npm run bootstrap:private`
  (from `web/`) reads the confidential repository locator from 1Password at run time and clones it
  into `private/`, refusing to overwrite a non-Git directory and never printing the locator.

### Changed

- **Downloaded report CSVs now identify the filters that actually produced their figures.** The
  export records resolved basis, as-of date, period, or bank account as applicable, including server
  defaults. A requested filter that the report does not use is omitted rather than presented as
  evidence that it narrowed the data. Filenames include a period only when the report applied one.
- **Authorized maintainer workspaces are now portable without exposing confidential material.** The
  public clone remains self-contained, while maintainers can restore a separately versioned private
  checkout and inject repository-specific local credentials from 1Password at runtime. A public
  `.env.example` documents safe local defaults; real `.env` files are not transferred between
  computers.

### Fixed

- **Migration opening balances can no longer land on different cutover dates.** The first opening
  balance that posts establishes one date for the organization; every later balance import,
  corrected re-import, and verification must match it. The onboarding wizard now requires an
  explicit date instead of silently choosing today, then restores the established date as read-only.
- **Onboarding import results now stay with the selection that produced them.** Switching an entity
  or balance type, or toggling corrected re-import mode, now starts a clean upload view so an old
  result cannot appear under the new selection. Completed-import progress and the chosen balance
  cutover date stay intact, and keyboard focus remains on the corrected re-import control after its
  mode changes.
- **An import error message no longer sticks to the wrong import type.** On the onboarding import
  step, if a CSV upload failed and you then picked a different import type without uploading
  anything, the failure message stayed on screen — reading as though the type you had just selected
  was the one that failed. Switching type now clears it, so a message on screen always refers to the
  file you actually uploaded.

### Security

- **Product money flows are now guarded from using the migration-only balance-forward path.** A
  build-time architecture check restricts the journal interface that accepts arbitrary opening
  positions to the seed fixtures and migration importer, so future features must use the reviewed
  business-event posting templates instead of bypassing their accounting guards.

## [0.10.0] - 2026-08-21

### Added

- **The all-owner balances report can now be read on a cash or accrual basis.** A Basis control on
  that report switches between what owners have been _paid_ (cash) and what they have _earned_
  (accrual) — the two genuinely differ, because rent counts toward an owner when it is charged on
  the accrual basis and when the money arrives on the cash basis. Held deposits are the same figure
  either way and do not move. The label above the preview reports the basis the server actually
  used, and CSV exports match what is on screen. No other report offers the control, because no
  other report's figures change with it — the previous switch was removed for exactly that reason.
  Owner disbursements, management fees and the dashboard are unaffected and remain on the cash
  basis: money is only ever paid out against cash actually received.

### Changed

- **Saving is a little faster, and an expired security token can no longer fail a save.** Every
  action that records something — a payment, an adjustment, an import — used to fetch a fresh
  security token before sending, adding a round-trip to each save. The app now sends saves directly
  and refreshes the token only when it is actually missing or expired, retrying the save once
  automatically in that case instead of showing an error.
- **When a screen fails to load, it now says what went wrong and gives you a reference to quote.**
  Pages that could not load their data used to show the same generic message whatever the cause, and
  the support reference the server had already generated was thrown away before anything could show
  it. The explanation the server sends is now displayed, along with that reference — the same
  treatment saving and submitting already had.

### Removed

- **The report builder's cash/accrual switch is gone.** It never changed the figures it appeared to
  control: switching it reloaded the report and returned exactly the same numbers, so it could read as
  confirmation that a total was on the accrual basis when it was on the cash basis. Owner statements
  are unaffected and keep their own working basis switch, which does change what it shows. Letting the
  other reports be read on either basis is planned separately.

### Fixed

- **Reports can now be narrowed by owner, property and bank account.** Several reports are meant to be
  filtered that way, but the controls never appeared — only the period filter did — so those reports
  could only be run across everything at once. The right controls now show for each report, and
  choosing one narrows both the preview on screen and the exported CSV.

### Security

- **Two-factor enrollment now survives a redeploy.** The keys that encrypt authenticator secrets and
  recovery codes are stored with the rest of the data instead of inside the running container, so
  restarting or redeploying the application no longer risks making every enrolled user's second factor
  unreadable — which would have locked those accounts out of sign-in with no way back. Where the
  deployment supplies one, a separate managed key now protects those keys in turn, so they are not
  readable from the database alone.
- **Per-client sign-in throttling can now be configured correctly behind a proxy.** The application can
  be told which proxy to believe about a request's origin, which is what lets the sign-in rate limit
  count each client separately rather than lumping everyone together. It is off until a deployment
  names its proxy, refuses to start if it is switched on without one, and says so at startup while it
  remains unset.

## [0.9.0] - 2026-08-18

### Changed

- **Statement delivery now keeps a history instead of a single status.** A statement is issued once as
  an immutable document; each attempt to send it is recorded separately, and what became of that
  attempt — queued, accepted by the email provider, delivered to the recipient, bounced, or failed
  before it ever reached the provider — is appended as its own entry. Previously one record carried one
  status that was overwritten as things changed, and the status `Sent` meant only that the provider had
  accepted the message, which read as success even when nothing reached the owner. Now a message the
  provider accepted and the recipient's server then bounced shows both facts, and resending is a fresh
  attempt at the same document rather than an edit to the old one — so an owner who eventually receives
  a statement provably received the same one that bounced.

### Security

- **A statement's delivery history can no longer be altered or erased by the application.** Every
  record of what was issued, what was sent, and what the email provider reported is append-only at the
  database level — the running application holds no permission to update or delete any of it. The
  previous delivery record deliberately kept an update permission so its status could be rewritten in
  place, which meant the record of a delivery attempt was, by design, editable after the fact.

## [0.8.0] - 2026-08-18

### Added

- **The audit trail now names the system process behind automated activity.** Journal entries and
  audit events record the acting person or the responsible process — the demo seeder, the nightly
  invariant sweep, a CLI verb — and both the per-entry trail and the compliance pack's audit extract
  show it as `System (invariant-sweep)` instead of a bare `System`. Previously every automated write
  looked identical to every other one, and identical to a write with no recorded actor at all, so
  neither an operator nor an examiner could tell them apart. Records written before this release keep
  their blank attribution and still read as plain `System` — they are now distinguishable from a
  modern row rather than blending in.

### Changed

- **A write that does not say who is accountable is refused.** Recording activity without a declared
  actor now fails immediately instead of saving an unattributable row. Every path in the application
  already declares one, so this changes no existing workflow.

### Fixed

- **Upgrading a database that already holds tenants or units** — the 0.7.0 migration that renamed
  `units.status` to `availability` and `tenants.status` to `lifecycle_status` had its data backfill
  filtered out by row-level security, so it rewrote no rows and the check constraint it added
  immediately afterwards rejected every pre-existing value. An empty database was unaffected, which
  is why the release shipped; any installation carrying real data could not migrate past it. New
  migrations are now replayed against a seeded database in CI, and their source is scanned for the
  same mistake in the cases a replay cannot reach, so a backfill that quietly touches nothing fails
  the build instead of the upgrade.

### Security

- _Nothing yet._

## [0.7.0] - 2026-08-17

### Changed

- **Derived tenant standing and unit occupancy** — Tenant lifecycle now records only the operational
  relationship (`current`, `evicting`, or `past`), while delinquent balance and unapplied credit are
  derived independently from Accounting and may coexist. Unit occupancy is now derived from the lease
  effective on the requested date, separately from stored operational availability (`available` or
  `unavailable`), so a leased unit can remain occupied while unavailable. Existing `late`/`prepaid`
  tenant rows migrate to `current`, existing `occupied`/`vacant` unit rows migrate to `available`, and
  the API, imports, reports, generated client, and UI expose the independent concepts. See
  [ADR-038](docs/adr/ADR-038-derived-financial-standing-and-occupancy.md).

## [0.6.0] - 2026-08-16

### Changed

- **Effective-dated lease attribution** — Tenant money commands now derive owner, property and unit
  dimensions from the non-pending lease whose inclusive term contains the command's accounting date.
  Backdated activity can therefore use an ended historical lease, while future and expired active
  rows can no longer supply today's posting or Directory context. Current Directory views use the
  UTC date, and rent scheduling uses the selected period. Non-pending lease terms may not overlap for
  the same tenant or unit; command validation and PostgreSQL exclusion constraints enforce the rule,
  while pending terms may overlap until activation. See
  [ADR-037](docs/adr/ADR-037-effective-dated-lease-attribution.md).

## [0.5.0] - 2026-08-16

### Changed

- **Unambiguous organization and tenant language** — Public documentation and operator diagnostics
  now call the property-management company and RLS isolation boundary an organization, while tenant
  is reserved for the person or named party responsible under a residential lease. Single-organization
  work is the organization plane and carries organization context; the RLS boundary and product
  behavior are unchanged.

- **Unambiguous bank-account purposes** — Settings and migration onboarding now distinguish the
  operating trust account and security-deposit trust account (inside the trust equation) from the PM
  operating account (outside it). Bank purpose is stated as immutable after creation because it fixes
  the provisioned account class and fiduciary boundary; the existing `trust`, `deposit`, and
  `operating` API values and accounting behavior are unchanged.

### Fixed

- **Canonical dashboard financial metrics** — The dashboard trust total and account panel now exclude
  PM operating cash; available-to-disburse applies each owner's management fee and reserve floor;
  tenant payments are counted from `PaymentReceived` cash events rather than every owner-equity
  credit; and scheduled rent is shown separately as a prorated billing baseline instead of a
  collection-rate denominator. Owner contributions no longer inflate receipts, while payments of
  prior-period charges count in the month received.

## [0.4.0] - 2026-08-13

### Added

- **Effective-dated property ownership transfers** — PM staff can now record a property sale through
  one idempotent API workflow that appends the ownership transition and hands every held security
  deposit from the seller's responsibility bucket to the buyer's in the same transaction. The
  handoff moves neither cash nor owner equity, preserves all prior journal attribution, and makes new
  charges, payments, deposits, credits and bulk-run postings use the owner effective on their
  accounting date. Ordinary property edits can no longer change ownership. Closed accounting
  periods, reconciled deposit-bank months, future closings, and backdated transfers that would strand
  later seller-attributed deposit activity are rejected rather than creating an inconsistent ledger.
  Imported deposit opening positions now carry property attribution, and deposit dispositions guard
  the exact tenant/property/owner/bank liability bucket. See
  [ADR-036](docs/adr/ADR-036-effective-dated-property-ownership-transfer.md).

## [0.3.0] - 2026-08-13

### Added

- **Capability control in production** — feature flags, per-organization entitlements and cohort
  rules can now be changed in a running production environment without a deployment or a restart,
  through a manual-trigger job that runs the same application image from inside the private network
  the database sits on. Turning a capability off reaches live traffic in seconds rather than waiting
  for a release. Every change records the person accountable for it in an append-only platform audit
  trail, and a change that names nobody is refused outright rather than recorded against an anonymous
  process — those records can never be corrected afterwards. Reading capability state is never
  refused, so it stays available while an incident is being diagnosed.

  Whether a capability is on is answered from two independent sources — an operations toggle and a
  per-organization entitlement — so an emergency shutoff can never be mistaken for a customer losing
  something they pay for, and a rollout can never hand out a paid capability by accident. Capabilities
  decide only whether a path is reachable; they never change an amount an accounting event produces.
  See [ADR-028](docs/adr/ADR-028-platform-capability-model.md).

  New operator command: `capabilities` (`list`, `flag enable|disable|clear`, `grant`, `revoke`,
  `cohort add|remove`) — the only surface that writes this state; there is deliberately no endpoint
  and no screen for it. Documented in the
  [local-development runbook](docs/runbooks/local-dev.md#capability-state) and, for production, the
  [diagnostics runbook](docs/runbooks/diagnostics.md).

- **Bulk runs are protected against a capability changing underneath them** — a rent, late-fee or
  disbursement run now decides every item under one capability state, fixed when the run is confirmed,
  so a toggle flipped while a run is in flight cannot make its last item behave differently from its
  first. Two new conflict responses (both HTTP 409) guard the edges: `capabilities_changed` when the
  preview on screen was built under a state that has since moved — the screen reloads its preview by
  itself — and `capabilities_changed_since_prior_run` when an earlier run for the same period ran
  under a different state, which asks for a human decision rather than resolving itself. Concurrent
  confirms for the same org, run type and period are serialized before either state read, so two
  first runs cannot both observe an empty history and bypass that comparison. Confirming a
  run accepts a new `acknowledgeCapabilityChange` field for that decision, and each run records the
  state it ran under.

- **Separate readiness and liveness health checks** — `/api/health/ready` reports whether a replica
  should take traffic and stays unavailable until it has proven both that it can read capability state
  and that its sign-in roles are in place, while `/api/health` remains the simple liveness answer. A
  replica that starts while the database is slow, degraded, or completely unreachable is now held out
  of rotation and retried in the background until it is genuinely able to serve, rather than either
  crashing on startup or serving traffic it cannot answer. A configuration or permission problem that
  the database itself reports still fails the start immediately, because waiting would not fix it.

- **Late-fee policy is now editable in the app** — Settings gains a Late fees section for the
  organization defaults (rent due day, grace days, flat amount or percent-of-rent rate), and any
  individual lease can override those fields from that tenant's ledger page. Each field is
  independently either inherited or overridden, so a lease can take a custom grace period while
  still following the organization's fee amount, and a lease that deviates is flagged on the ledger
  header. The policy engine already existed and is unchanged; only the surface to configure it was
  missing, so late-fee terms previously could not be adjusted without a data import. The North
  Carolina statutory cap (the greater of $15 or 5% of monthly rent) is shown alongside the settings
  and continues to be applied automatically — it is a legal maximum, not a configurable field.

- **Nightly trust-invariant sweep** — the trust-accounting correctness invariants now run
  automatically as a scheduled job (07:00 UTC daily) across every org, not only when an engineer runs
  the CLI by hand. A violation is logged under a stable event id for alerting and recorded as a
  failed job run. The `check-invariants` command and the nightly job execute the exact same checks,
  so the two cannot drift apart. Scheduling is off by default and enabled in production, leaving
  local development and test runs unaffected.

- **All-scenario fixture org** — `seed --org scenario` provisions a fourth fixture org that
  exercises every posting template, workflow, and report at hand-verifiable density: 5 owners /
  11 units, provisioned post-sign-off through the real migration import path (accrual≠cash opening
  delta, pre-sign-off supersede, held-PM-fees position) and posted only through the engine across
  four months — proration, late-fee clamp boundaries, both disbursement exclusion reasons, deposit
  disposition with refund, prepayment lifecycle, a void/reversal pair, bank adjustments including a
  trust→trust transfer, statement import across all three match tiers with dedup, reconciliation
  lock/unlock-with-reason, and all three statement-delivery states. Seeds two PMAdmin (one
  TOTP-enrolled with a deterministic key) and the first two seeded PMStaff users, making the
  admin/staff authorization boundary exercisable against a running host. Figures are hand-authored
  tripwires locked by a new golden suite (`ScenarioGoldenTests`, `ScenarioSeederTests`), including
  an intended-until-C1 lifetime PM-income pin.

- **Published engineering docs** — the architecture blueprint (`docs/blueprint.md`: tech defaults,
  the multi-tenancy/RLS design, and the trust-accounting data model) and the Definition of Done
  (`CONTRIBUTING.md`) are now committed, so a public clone has the durable engineering references
  needed to understand and contribute to the codebase.
- **Documentation governance** — a public documentation index, classification and ownership policy,
  and sanitized product-scope contract now make the repository self-contained for contributors.
- **Documentation quality gate** — CI now formats, structurally lints, spell-checks, and validates
  public docs, including lifecycle metadata, private-link boundaries, command ownership, and ADR index
  consistency.
- **Changelog enforcement** — CI now fails a pull request that changes product source without adding
  to the `[Unreleased]` changelog section, so every shipped change is recorded before it merges;
  Dependabot bumps and a `skip-changelog` label are exempt.
- **Dark-theme visual regression** — the CI visual gate now covers the dark theme for the three
  theme-sensitive states (dashboard, ledger composer, owner statement) alongside the existing light
  baselines, so a dark design-token regression fails CI instead of shipping unnoticed.
- **Extended end-to-end coverage** — the CI e2e suite now exercises Directory-navigation depth
  (owner/property/tenant records, ⌘K jumps, and the record quick-switcher), the designed error and
  empty states (server-failure and no-data rendering), and keyboard-only operability (command
  palette, reconcile selection, focus return, autofocus, and focus-visible rings), closing the last
  of ADR-022's deferred coverage.
- **Trust Compliance Pack** — a one-click, PMAdmin-only audit bundle
  (`GET /api/reports/compliance-pack`) for a trust account × period, downloaded as a ZIP of discrete
  documents: a cover/index PDF carrying the period-end trust-equation tie-out, the trust-account
  ledger, the security-deposit liability register, the finalized reconciliation report snapshots, and
  a money-touching audit-log extract, plus a manifest. It composes existing reads (computes no new
  figures); no PM-income figure appears in any owner-facing artifact; generating a pack is itself
  audited; and a pack is produced only when every month in the period is reconciliation-locked (so the
  bundle can't change after it is handed to an auditor). Supported by period-end
  read parameters on the trust-equation and deposit-register reads (variance proven 0.00 at any
  as-of). See the ADR-016 addendum.
- **Full-stack boot gate** — the container CI job now brings up the Compose `full` profile
  (db → migrate → seed → app), waits for `/api/health`, and asserts the app served without ever
  restarting. It previously only proved the image compiled; nothing ever started it, so a startup
  misconfiguration could put the documented local stack into a silent restart loop and still pass
  every check. The restart-count assertion is the load-bearing one — a crash-looping container
  reports itself as `running` between bounces, so a liveness check alone does not catch it. Booting
  the stack subsumes the old build-only check and also builds the `migrator` image target, which no
  job built before.
- **Performance fixture and latency harness** — `seed --org load` provisions a ~300-unit synthetic
  org (25 owners, 40 properties, 12 months of activity, ~7,700 journal entries) generated entirely
  through the real posting engine and bulk-run engine, and a new `perf-probe` verb measures
  p50/p95/p99 on the four money-critical read paths — tenant ledger, dashboard, bank register, and
  owner statement — against a running host, exiting non-zero when p95 misses the 300 ms budget.
  The first measurement puts all four an order of magnitude inside budget, so no query and no index
  changed; notably the owner statement, assembled from the live journal, comes in at 21.7 ms p95, so
  ADR-016's revisit trigger for materializing statement read models has not fired at this scale.
  Method and numbers are recorded in `docs/perf.md`. Not a CI gate — runner variance would make a
  latency threshold flaky.
- **Data-handling and privacy compliance drafts** — a public `docs/compliance/` set now documents the
  GLBA data map, the encryption/access/retention posture, and a GLBA-style privacy-notice skeleton
  with explicit legal-review markers, giving the external compliance review a versioned engineering
  packet to finalize. Draft status; legal determinations are deferred to that review.
- **Correlation-id error surface** — every error response and error alert now carries a
  machine-readable `code` plus a correlation reference: a selectable `Reference: <32-hex>` string
  that is the same trace id Application Insights indexes as `operation_Id`, so an operator can quote
  it directly in a support conversation and an engineer can search on it with no separate lookup
  step. `ILogger` output now routes through OpenTelemetry to Application Insights (a local no-op
  until a connection string is configured), and a terminal exception handler ensures nothing falls
  through to a silent, uncoded 500. See ADR-025.
- **Diagnostics runbook** — `docs/runbooks/diagnostics.md` documents how to turn an on-screen
  correlation reference into an Application Insights query, and lists the stable `LogEvents` ids
  Track B's alert rules will key on.
- **Pre-sign-off import correction (supersede)** — a cutover operator can now correct an
  already-posted opening balance before sign-off instead of re-provisioning the whole org.
  `POST /api/onboarding/import-balances/{kind}/supersede` diffs a corrected file against the live
  opening positions per `source_ref` family: a changed figure posts a linked reversal (dated at the
  cutover boundary) plus a corrected revision (`#r{N}`); a position left out of the file is
  untouched (omission is not removal); a position resubmitted at $0.00 is removed outright. The
  successor batch records `supersedes_batch_id` for lineage, and after sign-off the endpoint returns
  409 — corrections become ordinary ledger reversals instead. A correction is all-or-nothing: a
  position whose corrected figure is rejected at post time rolls the whole batch back (409) rather
  than leaving that position's reversal committed without its replacement. See ADR-021.
- **Held-PM-fees opening import** — a fifth balance kind: an un-swept property-management-fee
  position sitting in a trust or deposit-purpose bank account now imports as a real opening position
  (a `pm_income` credit plus a `migration_clearing` contra, both bases, bank-dimensioned, no owner
  dimension — ADR-020 §5) instead of surfacing only as a migration-clearing residual. The migration
  verification report carries a dedicated **Held PM Fees (Cash)** line, sign-off is refused
  (`held_fees_not_attested`) until the operator attests to a non-zero position, and the PM-facing
  management-fee income report excludes opening-balance postings (and their voids) so an imported
  position never inflates in-period fee income.
- **Complete posting-template balance coverage** — the catalog balance property suite now proves the
  templates it previously skipped balanced per basis through the real engine: `FeeCharged` (all three
  fee kinds), `VendorPaid`, `RefundIssued` (both the prepayment and deposit sources), and the three
  bank-adjustment templates (fee, interest, and the trust→trust transfer). The load org's 12-month
  PM-income accumulation is pinned in the seeder alongside it (intended-until-C1 — the ADR-018 fee
  basis), so a deliberate basis change moves the pin in the same commit and a silent engine change
  fails the seed instead of passing unnoticed. A dedicated CI job now seeds the load fixture on
  every pull request, so the pin and the fixture's invariants gate merges instead of relying on
  someone running the seed locally; every event the suite stages is itself balance-asserted, and
  the suite rejects an empty posting rather than passing vacuously.

### Changed

- **Tenant financial attribution is deterministic** — a tenant can now have only one active lease,
  enforced by both lease commands and PostgreSQL. Pending and historical leases remain available,
  but every new tenant-account posting derives its owner, property, and unit from the single active
  lease and preserves those dimensions as immutable history. Attempts to activate a second lease are
  rejected instead of silently assigning payments or charges to whichever lease the database returns
  first. See [ADR-035](docs/adr/ADR-035-single-active-lease-financial-attribution.md).

- **Azure Monitor's ASP.NET Core distro remains deferred after a fresh evaluation** — the current
  manual OpenTelemetry pipeline keeps its conditional export, custom LeaseBook spans, correlated
  logs, and provider-only EF filtering without turning on a broader metrics, sampling, dependency-
  tracing, and Live Metrics surface. The evaluation also found that the distro disables query-string
  redaction by default, while LeaseBook's existing recipient-email leak guard confirms the current
  pipeline redacts values. ADR-025 now records the comparison and the explicit conditions for
  reconsidering adoption.

- **Backend tests now run on Microsoft Testing Platform v2** — command-line, CI, and supported
  Visual Studio Test Explorer execution now share the same xUnit runner instead of retaining a
  separate VSTest compatibility path. Contributor class and method filters use MTP syntax, and CI
  retains a TRX report from every backend test assembly. See
  [ADR-032](docs/adr/ADR-032-microsoft-testing-platform-v2.md).

- **Late-fee ambiguity can no longer masquerade as an age** — when one tenant has multiple active
  leases, the unattributable balance is now a distinct contract case instead of the magic age `-1`.
  Preview and confirmation both handle that case explicitly before grace-period or fee calculation,
  preserving the existing no-charge outcome while preventing a negative age from being mistaken for
  ordinary delinquency data.

- **Architecture guards now inspect compiled behavior where possible** — the error-contract and
  accounting capability-boundary gates now inspect compiled method, type, and string references
  instead of source spelling, so formatting, comments, file moves, and harmless member renames no
  longer break enforcement. The remaining cross-language and source-backed guards share one
  repository reader with explicit vacuity controls, keeping their file scope and diagnostics
  consistent.

- **TypeScript 7 and generated Hey API SDK** — the SPA now compiles with native TypeScript 7 and
  consumes named request functions and models generated by Hey API instead of
  `openapi-typescript`/`openapi-fetch`. The existing build-time contract drift gate remains enforced;
  the generator is isolated on TypeScript 5 until its CLI no longer depends on compiler APIs removed
  in TypeScript 7. See [ADR-030](docs/adr/ADR-030-hey-api-and-typescript-7.md).

- **Type-aware frontend linting** — the web build now uses `Oxlint` with its TypeScript-aware `tsgolint`
  engine instead of ESLint and typescript-eslint. The same `npm run lint` gate now catches unsafe
  typed operations across application, test, and Playwright code while removing the ESLint dependency
  stack and keeping generated OpenAPI declarations out of formatting and lint rewrites. See
  [ADR-029](docs/adr/ADR-029-frontend-linting-with-oxlint.md).

- **Release-impact classification during shipping** — the `/ship` workflow now inspects the branch
  diff and recommends a major, minor, or standard build increase with concrete evidence. Major and
  minor cuts require maintainer confirmation before `VERSION` and the dated changelog are changed;
  ordinary changes leave `VERSION` alone for the merge workflow to assign the next build.
- **Documentation containment** — the public roadmap now presents shipped capabilities and broad
  direction without internal execution details; milestone retrospectives, planning-session
  artifacts, and unvalidated migration research remain private.
- **Canonical documentation ownership** — architecture, accounting, development commands, product
  scope, and the Definition of Done now have explicit public owners; `CLAUDE.md` is a tool adapter
  over the canonical cross-agent contract in `AGENTS.md`.

### Fixed

- **Delinquency aging now allocates payments before assigning buckets** — tenant payments and general
  credits satisfy the oldest contractual due charge first, with stable journal ordering for ties.
  Aging contains only each charge's remaining amount, never produces negative buckets, and reports
  excess general credit separately. Late-fee assessment uses the same allocation replay to identify
  the specific open rent obligation it charges.

- **Late fees now follow the lease due date and the actual assessment day** — late day one is the
  day after rent is contractually due, and a fee becomes chargeable on late day five or a later
  lease threshold. Preview no longer ages balances to month-end, confirmation cannot create a
  future-dated assessment, and the fee posts on the confirmation date. Each fee now links directly
  to the still-open rent obligation it assesses, with database-backed one-fee-per-obligation
  protection; settling rent cannot be undone by leaving an unrelated tenant charge open.

- **Operator commands now fail predictably on malformed arguments** — `seed`,
  `check-invariants`, `capabilities`, and `perf-probe` now resolve through one strict command
  registry with a shared fixture-org vocabulary and exit-code contract. A mistyped
  `check-invariants --org` prints a concise usage error instead of an unhandled stack trace, while
  dangling, duplicate, malformed, or out-of-range performance-probe flags are rejected instead of
  silently falling back to defaults. CLI processes also skip the web host's unrelated best-effort
  role-seeding attempt, so their own actionable failure is the first one an operator sees.

- **Late-fee confirms now recheck eligibility before posting** — a stale or hand-crafted confirm
  could name a lease that preview had rejected because it was still within its grace period or its
  delinquency could not be attributed across multiple active leases. Planning refreshed the
  delinquency data but did not reapply those two gates, so that selected lease could still be
  charged. Confirm now excludes it from posting using the current data, matching the preview rule.

- **Per-lease late-fee overrides are now validated** — a lease could be saved with a negative late
  fee, a rent due day outside 1–28, or an unrecognized fee type, none of which the equivalent
  organization-level settings allowed. The invalid fee type surfaced as a server error rather than a
  validation message, and the out-of-range numbers were accepted silently and then fed the late-fee
  run. Both write paths now share one set of rules, and the fee rate is bounded at 100% on each (it
  was previously bounded below but not above). Inheriting a field — leaving an override unset — stays
  valid, and an explicit zero remains distinct from inheriting.

- **The organization's late-fee defaults are readable through the API** — they could be written but
  never read back, so no client could display the policy currently in force.

- **A mistyped `seed --org` now explains itself without a database** — the command validated its
  argument only after connecting, so a typo with no database reachable surfaced as a connection
  error instead of the usage message naming the valid fixture orgs. Validation now happens first.
  The behavior contract is unchanged: an unknown org still exits non-zero and never seeds.

- **Owner deposit balances now fall when a deposit is disposed** — `DepositApplied` and
  `RefundIssued` debited the security-deposit liability with a tenant dimension but no owner
  dimension, while `DepositCollected` and the opening-balance import credit it with one. Per-tenant
  reads (deposit register, tenant ledger) always cleared correctly, but the owner-attributed deposit
  column — owner balances and the dashboard — never came back down after a move-out, overstating
  every owner who had ever had a deposit released. Deposit dispositions now carry the owner
  dimension their collection carried; prepayment refunds carry no owner dimension, matching how
  prepayments are collected. A new swept invariant (**I7**: a held security deposit stays ≥ 0 per
  owner bucket, not just per tenant) makes any future dimension asymmetry fail
  `check-invariants` — the previous shape left every per-tenant invariant clean.
- **Demo leases no longer read as expired** — all seven demo leases ended 2026-05-31 while still
  marked `Active` and while the demo journal charges June 2026 rent; their terms now extend to
  2027-05-31 (directory-only — no golden figure moves). The demo dataset source
  (`seed/demo-org.json`) was also trimmed to materialized reality: prototype-only narrative the
  seed never reproduces (a vendor payment, a refund check, the hand-written May owner statement,
  the PM-operating clearance split, and inflated 152/64/23 header counts) is removed — those
  scenarios now live in the all-scenario fixture org instead.
- **`app-up` health wait polls the right port** — the dev scripts' full-stack health wait defaulted
  to `http://localhost:8080/api/health` while Compose publishes the app on host port `8082`, so
  `./scripts/dev.ps1 app-up` (and `dev.sh`) always reported "App did not answer within the timeout"
  even when the stack came up healthy — misleading exactly when diagnosing a real startup failure.
  Both scripts now default to `8082`, matching the Compose default and the README port map; the
  `LEASEBOOK_APP_PORT` override is unchanged.
- **Modal focus management** — closing a dialog now returns focus to the control that opened it, and
  opening one moves focus to its first field (falling back to a button when the dialog has no field),
  fixing a keyboard focus-order gap (WCAG 2.4.3) surfaced by the new keyboard-only e2e.
- **Not-found entry void returns 404** — voiding a nonexistent or cross-org journal entry now returns
  a 404 (`entry_not_found`) instead of a generic 500, matching the read endpoints; the nonexistent and
  cross-org cases are indistinguishable, so there is no existence oracle.
- **Local full-stack run starts again** — the Compose `app` service did not set an environment, so it
  defaulted to Production and the new startup guards failed it on the empty `AllowedHosts`; with
  `restart: unless-stopped` that was a silent crash loop that left `./scripts/dev.ps1 app-up`
  unusable. The service is now explicitly `Development`, matching the `seed` service beside it.
- **Container binds its documented ingress port** — `appsettings.Development.json` pinned `Urls` to
  the inner-loop address `http://localhost:5080`, which overrode the image's `ASPNETCORE_HTTP_PORTS`
  and made the container listen on loopback:5080 instead of `:8080`, so the published port answered
  nothing. That key was redundant — the inner loop already gets `:5080` from `launchSettings.json`
  and the e2e host passes `--urls` explicitly — so it has been removed.
- **Reachable frontend error copy** — two error responses (`not_tied`, `statement_not_balanced`) set
  a human-readable `title` but never the machine-readable `code` extension every frontend error
  mapper reads, so the friendly copy already written for one of them could never render. Every error
  response now goes through one factory that stamps `code` consistently, enforced by a build-time
  source scan; the frontend's five independently drifted error mappers were consolidated into one.
- **Owner statements no longer fail for months containing voided entries or migration opening
  positions.** A void now nets inside the section of the entry it reverses, and opening-balance
  entries dated inside the statement month fold into the beginning balance; the statement tie-out
  remains an independent journal re-check.
- **Local docs gate runs clean** — the prettier docs globs no longer reach gitignored
  `docs/superpowers/` session scratch, so `npm run docs:check` now passes locally exactly where CI
  enforces it.
- **`seed --org` is strict** — an unknown or missing fixture name now exits non-zero with a usage
  message instead of silently seeding the demo org, so a typo'd fixture name fails loudly rather than
  provisioning the wrong org.
- **Deterministic load fixture** — `LoadSeeder` consumes PRNG draws in fixture order rather than
  database row order, so the 300-unit fixture's figures stay reproducible across Postgres plan
  changes (the run-preview read it drew against has no `ORDER BY`).

### Security

- **Frontend dependency vulnerabilities cleared** — all four high-severity advisories against the web
  dependency tree are resolved: React Router moved to v8 (the CSRF advisory's only patched line; the
  `react-router-dom` package no longer exists in v8, so the SPA now depends on `react-router`
  directly with identical APIs), the `js-yaml` override raised to the patched 4.3 line, and the
  `brace-expansion` denial-of-service advisories cleared — including a nested copy pinned inside the
  API-client generator's toolchain, forced onto the patched line via a scoped `minimatch` override
  (documented in `web/package.json` with its removal trigger). `npm audit` reports zero
  vulnerabilities; the generated API client was regenerated against a running host and is
  byte-identical.
- **Host security hardening** — a defense-in-depth pass on the backend: security response headers and
  a strict Content-Security-Policy on every response (including error responses), production
  host-header filtering, secure cookies outside Development, rate limiting on the authentication
  endpoints, config-gated multi-factor enforcement for admin accounts, encryption of sensitive
  authentication data at rest, an authorization-matrix regression guard, and a fail-fast startup check
  that blocks a non-Development boot when required security configuration is missing.
- **Safe error responses** — error responses and import row errors no longer include internal
  exception detail; unexpected errors return a generic response with a support reference.

## [0.2.0] - 2026-07-09

### Added

- **Foundations** — email/password authentication with TOTP multi-factor, role-based authorization,
  PostgreSQL row-level security as the tenancy boundary (three database roles; per-transaction
  `SET LOCAL app.org_id`), an append-only audit log, the design system ported from the prototype,
  and a CI pipeline (build, tests against real PostgreSQL, web type-check/build, container build,
  secret scan, format/lint gates).
- **Trust-accounting engine** — a double-entry journal written only through dual-basis
  (cash/accrual) posting templates keyed to business events, a single write path, linked
  void/reversal, accounting periods, and a continuously-tested invariant suite (per-basis balance,
  the trust equation, deposit-liability non-negativity, management-income isolation).
- **Directory** — owners, properties, units, tenants, and lite leases, with list and detail screens,
  trigram-backed full-text search, a ⌘K command palette, and a dashboard showing all-owner ending
  balances at zero clicks.
- **Tenant ledger action hub** — record a payment or charge in place (≤ 3 interactions),
  collect/hold/apply deposits and prepayments, void with a linked reversal and a per-entry audit
  drawer, and a filterable, CSV-exportable running-balance ledger.
- **Banking & reconciliation** — a bank register and clearance layer projected from the immutable
  journal, reconcile-in-place to $0 with finalize, a per-account period lock, and an immutable
  reconciliation report, plus CSV statement import with auto-match and de-duplication (and the
  composite `(org_id, id)` journal-dimension foreign keys from the ADR-008 revisit).
- **Owner statements & reporting** — per-owner statements (per property or consolidated, in the
  org's selected basis) with a structural statement-to-ledger tie-out that blocks issuance on any
  non-zero variance, a computed fiduciary-integrity panel (PM income excluded, deposits recognized
  on application, variance $0.00), and a report catalog with real filters and live preview — owner
  statement, all-owner ending balances, trust-account ledger, bank reconciliation, deposit-liability
  register, rent roll, delinquency aging, and (PM-facing) management-fee income — each rendered to
  print-grade PDF (QuestPDF) or CSV, with a delivery seam that stores the immutable sent artifact.
  The statement engine reads across module schemas as the one sanctioned reporting read layer
  (ADR-016).
- **Bulk operations** — preview-confirm-post runs for the batch-shaped work: a monthly rent charge
  run (idempotent per month, proration at term boundaries), a late-fee run (grace/flat/percent
  policy with the NC §42-46 statutory clamp), and an owner disbursement run (per-owner net payable,
  held-back reserve, negative-balance exclusions, folding in the management-fee assessment) — each
  reviewable before posting and recorded as an auditable run with its preview snapshot
  (ADR-017/018/019).
- **Migration toolkit & import-first onboarding** — a tolerant CSV parse/validate library with
  per-entity AppFolio profiles, balance-forward opening-balance posting against a Migration Clearing
  account that nets to $0.00 per basis exactly when the import ties, a hard verification sign-off
  gate (go-live blocked until imported totals reconcile to the AppFolio closing figures), and a
  guided import-first onboarding wizard — a clean, verified cutover with no fabricated history
  (ADR-020/021).
- **Product hardening (M8, first tranche)** — the Playwright e2e suite now runs in CI with an automated
  WCAG 2 AA accessibility gate across every routed page (ADR-022) — now scanning both the light and
  dark themes, with the dark-theme contrast fixes (muted text, on-accent and accent-emphasis
  foregrounds, and two background-only buttons) it surfaced — visual-regression baselines on
  money-critical states via Playwright's built-in screenshot comparator with CI-rendered Linux
  baselines (ADR-023), and the authored Azure infrastructure (Bicep modules plus dev/prod deploy
  workflows, pending operator enablement).

### Security

- **Seeder production guard** — the demo and cutover seeders refuse to run outside a non-Production
  environment (fail-closed: an unset environment is treated as Production), so the source-committed
  admin credential can never provision a reachable org.
- **CSV formula-injection guard** — free-text cells in the ledger, owner-statement, and
  report-catalog CSV exports are neutralized (leading `= + - @`, tab, and carriage-return payloads),
  so an imported AppFolio value cannot execute as a formula when staff open the export in Excel.

<!-- Section vocabulary (Keep a Changelog): Added, Changed, Deprecated, Removed, Fixed, Security.
     Each merge adds the dated section for the version it mints (node scripts/next-version.mjs),
     e.g.:

## [0.1.0] - YYYY-MM-DD
### Added
- Initial public release.

     and add a matching link reference at the bottom. -->

[Unreleased]: https://github.com/jwh3times/LeaseBook/compare/v0.52.39...HEAD
[0.52.39]: https://github.com/jwh3times/LeaseBook/compare/v0.52.38...v0.52.39
[0.52.38]: https://github.com/jwh3times/LeaseBook/compare/v0.52.37...v0.52.38
[0.52.37]: https://github.com/jwh3times/LeaseBook/compare/v0.52.36...v0.52.37
[0.52.36]: https://github.com/jwh3times/LeaseBook/compare/v0.52.35...v0.52.36
[0.52.35]: https://github.com/jwh3times/LeaseBook/compare/v0.52.34...v0.52.35
[0.52.34]: https://github.com/jwh3times/LeaseBook/compare/v0.52.33...v0.52.34
[0.52.33]: https://github.com/jwh3times/LeaseBook/compare/v0.52.32...v0.52.33
[0.52.32]: https://github.com/jwh3times/LeaseBook/compare/v0.52.31...v0.52.32
[0.52.31]: https://github.com/jwh3times/LeaseBook/compare/v0.52.30...v0.52.31
[0.52.30]: https://github.com/jwh3times/LeaseBook/compare/v0.52.29...v0.52.30
[0.52.29]: https://github.com/jwh3times/LeaseBook/compare/v0.52.28...v0.52.29
[0.52.28]: https://github.com/jwh3times/LeaseBook/compare/v0.52.27...v0.52.28
[0.52.27]: https://github.com/jwh3times/LeaseBook/compare/v0.52.26...v0.52.27
[0.52.26]: https://github.com/jwh3times/LeaseBook/compare/v0.52.25...v0.52.26
[0.52.25]: https://github.com/jwh3times/LeaseBook/compare/v0.52.24...v0.52.25
[0.52.24]: https://github.com/jwh3times/LeaseBook/compare/v0.52.23...v0.52.24
[0.52.23]: https://github.com/jwh3times/LeaseBook/compare/v0.52.22...v0.52.23
[0.52.22]: https://github.com/jwh3times/LeaseBook/compare/v0.52.21...v0.52.22
[0.52.21]: https://github.com/jwh3times/LeaseBook/compare/v0.52.20...v0.52.21
[0.52.20]: https://github.com/jwh3times/LeaseBook/compare/v0.52.19...v0.52.20
[0.52.19]: https://github.com/jwh3times/LeaseBook/compare/v0.52.18...v0.52.19
[0.52.18]: https://github.com/jwh3times/LeaseBook/compare/v0.52.17...v0.52.18
[0.52.17]: https://github.com/jwh3times/LeaseBook/compare/v0.52.16...v0.52.17
[0.52.16]: https://github.com/jwh3times/LeaseBook/compare/v0.52.15...v0.52.16
[0.52.15]: https://github.com/jwh3times/LeaseBook/compare/v0.52.14...v0.52.15
[0.52.14]: https://github.com/jwh3times/LeaseBook/compare/v0.52.13...v0.52.14
[0.52.13]: https://github.com/jwh3times/LeaseBook/compare/v0.52.12...v0.52.13
[0.52.12]: https://github.com/jwh3times/LeaseBook/compare/v0.52.11...v0.52.12
[0.52.11]: https://github.com/jwh3times/LeaseBook/compare/v0.52.10...v0.52.11
[0.52.10]: https://github.com/jwh3times/LeaseBook/compare/v0.52.9...v0.52.10
[0.52.9]: https://github.com/jwh3times/LeaseBook/compare/v0.52.8...v0.52.9
[0.52.8]: https://github.com/jwh3times/LeaseBook/compare/v0.52.7...v0.52.8
[0.52.7]: https://github.com/jwh3times/LeaseBook/compare/v0.52.6...v0.52.7
[0.52.6]: https://github.com/jwh3times/LeaseBook/compare/v0.52.5...v0.52.6
[0.52.5]: https://github.com/jwh3times/LeaseBook/compare/v0.52.4...v0.52.5
[0.52.4]: https://github.com/jwh3times/LeaseBook/compare/v0.52.3...v0.52.4
[0.52.3]: https://github.com/jwh3times/LeaseBook/compare/v0.52.2...v0.52.3
[0.52.2]: https://github.com/jwh3times/LeaseBook/compare/v0.52.1...v0.52.2
[0.52.1]: https://github.com/jwh3times/LeaseBook/compare/v0.52.0...v0.52.1
[0.52.0]: https://github.com/jwh3times/LeaseBook/compare/v0.51.1...v0.52.0
[0.51.1]: https://github.com/jwh3times/LeaseBook/compare/v0.51.0...v0.51.1
[0.51.0]: https://github.com/jwh3times/LeaseBook/compare/v0.50.2...v0.51.0
[0.50.2]: https://github.com/jwh3times/LeaseBook/compare/v0.50.1...v0.50.2
[0.50.1]: https://github.com/jwh3times/LeaseBook/compare/v0.50.0...v0.50.1
[0.50.0]: https://github.com/jwh3times/LeaseBook/compare/v0.49.0...v0.50.0
[0.49.0]: https://github.com/jwh3times/LeaseBook/compare/v0.48.0...v0.49.0
[0.48.0]: https://github.com/jwh3times/LeaseBook/compare/v0.47.0...v0.48.0
[0.47.0]: https://github.com/jwh3times/LeaseBook/compare/v0.46.6...v0.47.0
[0.46.6]: https://github.com/jwh3times/LeaseBook/compare/v0.46.5...v0.46.6
[0.46.5]: https://github.com/jwh3times/LeaseBook/compare/v0.46.4...v0.46.5
[0.46.4]: https://github.com/jwh3times/LeaseBook/compare/v0.46.3...v0.46.4
[0.46.3]: https://github.com/jwh3times/LeaseBook/compare/v0.46.2...v0.46.3
[0.46.2]: https://github.com/jwh3times/LeaseBook/compare/v0.46.1...v0.46.2
[0.46.1]: https://github.com/jwh3times/LeaseBook/compare/v0.46.0...v0.46.1
[0.46.0]: https://github.com/jwh3times/LeaseBook/compare/v0.45.5...v0.46.0
[0.45.5]: https://github.com/jwh3times/LeaseBook/compare/v0.45.4...v0.45.5
[0.45.4]: https://github.com/jwh3times/LeaseBook/compare/v0.45.3...v0.45.4
[0.45.3]: https://github.com/jwh3times/LeaseBook/compare/v0.45.2...v0.45.3
[0.45.2]: https://github.com/jwh3times/LeaseBook/compare/v0.45.1...v0.45.2
[0.45.1]: https://github.com/jwh3times/LeaseBook/compare/v0.45.0...v0.45.1
[0.45.0]: https://github.com/jwh3times/LeaseBook/compare/v0.44.0...v0.45.0
[0.44.0]: https://github.com/jwh3times/LeaseBook/compare/v0.43.64...v0.44.0
[0.43.64]: https://github.com/jwh3times/LeaseBook/compare/v0.43.63...v0.43.64
[0.43.63]: https://github.com/jwh3times/LeaseBook/compare/v0.43.62...v0.43.63
[0.43.62]: https://github.com/jwh3times/LeaseBook/compare/v0.43.61...v0.43.62
[0.43.61]: https://github.com/jwh3times/LeaseBook/compare/v0.43.60...v0.43.61
[0.43.60]: https://github.com/jwh3times/LeaseBook/compare/v0.43.59...v0.43.60
[0.43.59]: https://github.com/jwh3times/LeaseBook/compare/v0.43.58...v0.43.59
[0.43.58]: https://github.com/jwh3times/LeaseBook/compare/v0.43.57...v0.43.58
[0.43.57]: https://github.com/jwh3times/LeaseBook/compare/v0.43.56...v0.43.57
[0.43.56]: https://github.com/jwh3times/LeaseBook/compare/v0.43.55...v0.43.56
[0.43.55]: https://github.com/jwh3times/LeaseBook/compare/v0.43.54...v0.43.55
[0.43.54]: https://github.com/jwh3times/LeaseBook/compare/v0.43.53...v0.43.54
[0.43.53]: https://github.com/jwh3times/LeaseBook/compare/v0.43.52...v0.43.53
[0.43.52]: https://github.com/jwh3times/LeaseBook/compare/v0.43.51...v0.43.52
[0.43.51]: https://github.com/jwh3times/LeaseBook/compare/v0.43.50...v0.43.51
[0.43.50]: https://github.com/jwh3times/LeaseBook/compare/v0.43.49...v0.43.50
[0.43.49]: https://github.com/jwh3times/LeaseBook/compare/v0.43.48...v0.43.49
[0.43.48]: https://github.com/jwh3times/LeaseBook/compare/v0.43.47...v0.43.48
[0.43.47]: https://github.com/jwh3times/LeaseBook/compare/v0.43.46...v0.43.47
[0.43.46]: https://github.com/jwh3times/LeaseBook/compare/v0.43.45...v0.43.46
[0.43.45]: https://github.com/jwh3times/LeaseBook/compare/v0.43.44...v0.43.45
[0.43.44]: https://github.com/jwh3times/LeaseBook/compare/v0.43.43...v0.43.44
[0.43.43]: https://github.com/jwh3times/LeaseBook/compare/v0.43.42...v0.43.43
[0.43.42]: https://github.com/jwh3times/LeaseBook/compare/v0.43.41...v0.43.42
[0.43.41]: https://github.com/jwh3times/LeaseBook/compare/v0.43.40...v0.43.41
[0.43.40]: https://github.com/jwh3times/LeaseBook/compare/v0.43.39...v0.43.40
[0.43.39]: https://github.com/jwh3times/LeaseBook/compare/v0.43.38...v0.43.39
[0.43.38]: https://github.com/jwh3times/LeaseBook/compare/v0.43.37...v0.43.38
[0.43.37]: https://github.com/jwh3times/LeaseBook/compare/v0.43.36...v0.43.37
[0.43.36]: https://github.com/jwh3times/LeaseBook/compare/v0.43.35...v0.43.36
[0.43.35]: https://github.com/jwh3times/LeaseBook/compare/v0.43.34...v0.43.35
[0.43.34]: https://github.com/jwh3times/LeaseBook/compare/v0.43.33...v0.43.34
[0.43.33]: https://github.com/jwh3times/LeaseBook/compare/v0.43.32...v0.43.33
[0.43.32]: https://github.com/jwh3times/LeaseBook/compare/v0.43.31...v0.43.32
[0.43.31]: https://github.com/jwh3times/LeaseBook/compare/v0.43.30...v0.43.31
[0.43.30]: https://github.com/jwh3times/LeaseBook/compare/v0.43.29...v0.43.30
[0.43.29]: https://github.com/jwh3times/LeaseBook/compare/v0.43.28...v0.43.29
[0.43.28]: https://github.com/jwh3times/LeaseBook/compare/v0.43.27...v0.43.28
[0.43.27]: https://github.com/jwh3times/LeaseBook/compare/v0.43.26...v0.43.27
[0.43.26]: https://github.com/jwh3times/LeaseBook/compare/v0.43.25...v0.43.26
[0.43.25]: https://github.com/jwh3times/LeaseBook/compare/v0.43.24...v0.43.25
[0.43.24]: https://github.com/jwh3times/LeaseBook/compare/v0.43.23...v0.43.24
[0.43.23]: https://github.com/jwh3times/LeaseBook/compare/v0.43.22...v0.43.23
[0.43.22]: https://github.com/jwh3times/LeaseBook/compare/v0.43.21...v0.43.22
[0.43.21]: https://github.com/jwh3times/LeaseBook/compare/v0.43.20...v0.43.21
[0.43.20]: https://github.com/jwh3times/LeaseBook/compare/v0.43.19...v0.43.20
[0.43.19]: https://github.com/jwh3times/LeaseBook/compare/v0.43.18...v0.43.19
[0.43.18]: https://github.com/jwh3times/LeaseBook/compare/v0.43.17...v0.43.18
[0.43.17]: https://github.com/jwh3times/LeaseBook/compare/v0.43.16...v0.43.17
[0.43.16]: https://github.com/jwh3times/LeaseBook/compare/v0.43.15...v0.43.16
[0.43.15]: https://github.com/jwh3times/LeaseBook/compare/v0.43.14...v0.43.15
[0.43.14]: https://github.com/jwh3times/LeaseBook/compare/v0.43.13...v0.43.14
[0.43.13]: https://github.com/jwh3times/LeaseBook/compare/v0.43.12...v0.43.13
[0.43.12]: https://github.com/jwh3times/LeaseBook/compare/v0.43.11...v0.43.12
[0.43.11]: https://github.com/jwh3times/LeaseBook/compare/v0.43.10...v0.43.11
[0.43.10]: https://github.com/jwh3times/LeaseBook/compare/v0.43.9...v0.43.10
[0.43.9]: https://github.com/jwh3times/LeaseBook/compare/v0.43.8...v0.43.9
[0.43.8]: https://github.com/jwh3times/LeaseBook/compare/v0.43.7...v0.43.8
[0.43.7]: https://github.com/jwh3times/LeaseBook/compare/v0.43.6...v0.43.7
[0.43.6]: https://github.com/jwh3times/LeaseBook/compare/v0.43.5...v0.43.6
[0.43.5]: https://github.com/jwh3times/LeaseBook/compare/v0.43.4...v0.43.5
[0.43.4]: https://github.com/jwh3times/LeaseBook/compare/v0.43.3...v0.43.4
[0.43.3]: https://github.com/jwh3times/LeaseBook/compare/v0.43.2...v0.43.3
[0.43.2]: https://github.com/jwh3times/LeaseBook/compare/v0.43.1...v0.43.2
[0.43.1]: https://github.com/jwh3times/LeaseBook/compare/v0.43.0...v0.43.1
[0.43.0]: https://github.com/jwh3times/LeaseBook/compare/v0.42.12...v0.43.0
[0.42.12]: https://github.com/jwh3times/LeaseBook/compare/v0.42.11...v0.42.12
[0.42.11]: https://github.com/jwh3times/LeaseBook/compare/v0.42.10...v0.42.11
[0.42.10]: https://github.com/jwh3times/LeaseBook/compare/v0.42.9...v0.42.10
[0.42.9]: https://github.com/jwh3times/LeaseBook/compare/v0.42.8...v0.42.9
[0.42.8]: https://github.com/jwh3times/LeaseBook/compare/v0.42.7...v0.42.8
[0.42.7]: https://github.com/jwh3times/LeaseBook/compare/v0.42.6...v0.42.7
[0.42.6]: https://github.com/jwh3times/LeaseBook/compare/v0.42.5...v0.42.6
[0.42.5]: https://github.com/jwh3times/LeaseBook/compare/v0.42.4...v0.42.5
[0.42.4]: https://github.com/jwh3times/LeaseBook/compare/v0.42.3...v0.42.4
[0.42.3]: https://github.com/jwh3times/LeaseBook/compare/v0.42.2...v0.42.3
[0.42.2]: https://github.com/jwh3times/LeaseBook/compare/v0.42.1...v0.42.2
[0.42.1]: https://github.com/jwh3times/LeaseBook/compare/v0.42.0...v0.42.1
[0.42.0]: https://github.com/jwh3times/LeaseBook/compare/v0.41.8...v0.42.0
[0.41.8]: https://github.com/jwh3times/LeaseBook/compare/v0.41.7...v0.41.8
[0.41.7]: https://github.com/jwh3times/LeaseBook/compare/v0.41.6...v0.41.7
[0.41.6]: https://github.com/jwh3times/LeaseBook/compare/v0.41.5...v0.41.6
[0.41.5]: https://github.com/jwh3times/LeaseBook/compare/v0.41.4...v0.41.5
[0.41.4]: https://github.com/jwh3times/LeaseBook/compare/v0.41.3...v0.41.4
[0.41.3]: https://github.com/jwh3times/LeaseBook/compare/v0.41.2...v0.41.3
[0.41.2]: https://github.com/jwh3times/LeaseBook/compare/v0.41.1...v0.41.2
[0.41.1]: https://github.com/jwh3times/LeaseBook/compare/v0.41.0...v0.41.1
[0.41.0]: https://github.com/jwh3times/LeaseBook/compare/v0.40.6...v0.41.0
[0.40.6]: https://github.com/jwh3times/LeaseBook/compare/v0.40.5...v0.40.6
[0.40.5]: https://github.com/jwh3times/LeaseBook/compare/v0.40.4...v0.40.5
[0.40.4]: https://github.com/jwh3times/LeaseBook/compare/v0.40.3...v0.40.4
[0.40.3]: https://github.com/jwh3times/LeaseBook/compare/v0.40.2...v0.40.3
[0.40.2]: https://github.com/jwh3times/LeaseBook/compare/v0.40.1...v0.40.2
[0.40.1]: https://github.com/jwh3times/LeaseBook/compare/v0.40.0...v0.40.1
[0.40.0]: https://github.com/jwh3times/LeaseBook/compare/v0.39.40...v0.40.0
[0.39.40]: https://github.com/jwh3times/LeaseBook/compare/v0.39.39...v0.39.40
[0.39.39]: https://github.com/jwh3times/LeaseBook/compare/v0.39.38...v0.39.39
[0.39.38]: https://github.com/jwh3times/LeaseBook/compare/v0.39.37...v0.39.38
[0.39.37]: https://github.com/jwh3times/LeaseBook/compare/v0.39.36...v0.39.37
[0.39.36]: https://github.com/jwh3times/LeaseBook/compare/v0.39.35...v0.39.36
[0.39.35]: https://github.com/jwh3times/LeaseBook/compare/v0.39.34...v0.39.35
[0.39.34]: https://github.com/jwh3times/LeaseBook/compare/v0.39.33...v0.39.34
[0.39.33]: https://github.com/jwh3times/LeaseBook/compare/v0.39.32...v0.39.33
[0.39.32]: https://github.com/jwh3times/LeaseBook/compare/v0.39.31...v0.39.32
[0.39.31]: https://github.com/jwh3times/LeaseBook/compare/v0.39.30...v0.39.31
[0.39.30]: https://github.com/jwh3times/LeaseBook/compare/v0.39.29...v0.39.30
[0.39.29]: https://github.com/jwh3times/LeaseBook/compare/v0.39.28...v0.39.29
[0.39.28]: https://github.com/jwh3times/LeaseBook/compare/v0.39.27...v0.39.28
[0.39.27]: https://github.com/jwh3times/LeaseBook/compare/v0.39.26...v0.39.27
[0.39.26]: https://github.com/jwh3times/LeaseBook/compare/v0.39.25...v0.39.26
[0.39.25]: https://github.com/jwh3times/LeaseBook/compare/v0.39.24...v0.39.25
[0.39.24]: https://github.com/jwh3times/LeaseBook/compare/v0.39.23...v0.39.24
[0.39.23]: https://github.com/jwh3times/LeaseBook/compare/v0.39.22...v0.39.23
[0.39.22]: https://github.com/jwh3times/LeaseBook/compare/v0.39.21...v0.39.22
[0.39.21]: https://github.com/jwh3times/LeaseBook/compare/v0.39.20...v0.39.21
[0.39.20]: https://github.com/jwh3times/LeaseBook/compare/v0.39.19...v0.39.20
[0.39.19]: https://github.com/jwh3times/LeaseBook/compare/v0.39.18...v0.39.19
[0.39.18]: https://github.com/jwh3times/LeaseBook/compare/v0.39.17...v0.39.18
[0.39.17]: https://github.com/jwh3times/LeaseBook/compare/v0.39.16...v0.39.17
[0.39.16]: https://github.com/jwh3times/LeaseBook/compare/v0.39.15...v0.39.16
[0.39.15]: https://github.com/jwh3times/LeaseBook/compare/v0.39.14...v0.39.15
[0.39.14]: https://github.com/jwh3times/LeaseBook/compare/v0.39.13...v0.39.14
[0.39.13]: https://github.com/jwh3times/LeaseBook/compare/v0.39.12...v0.39.13
[0.39.12]: https://github.com/jwh3times/LeaseBook/compare/v0.39.11...v0.39.12
[0.39.11]: https://github.com/jwh3times/LeaseBook/compare/v0.39.10...v0.39.11
[0.39.10]: https://github.com/jwh3times/LeaseBook/compare/v0.39.9...v0.39.10
[0.39.9]: https://github.com/jwh3times/LeaseBook/compare/v0.39.8...v0.39.9
[0.39.8]: https://github.com/jwh3times/LeaseBook/compare/v0.39.7...v0.39.8
[0.39.7]: https://github.com/jwh3times/LeaseBook/compare/v0.39.6...v0.39.7
[0.39.6]: https://github.com/jwh3times/LeaseBook/compare/v0.39.5...v0.39.6
[0.39.5]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.39.5
[0.39.4]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.39.4
[0.39.3]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.39.3
[0.39.2]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.39.2
[0.39.1]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.39.1
[0.39.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.39.0
[0.38.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.38.0
[0.37.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.37.0
[0.36.1]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.36.1
[0.36.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.36.0
[0.35.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.35.0
[0.34.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.34.0
[0.33.2]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.33.2
[0.33.1]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.33.1
[0.33.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.33.0
[0.32.20]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.20
[0.32.19]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.19
[0.32.18]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.18
[0.32.17]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.17
[0.32.16]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.16
[0.32.15]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.15
[0.32.14]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.14
[0.32.13]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.13
[0.32.12]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.12
[0.32.11]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.11
[0.32.10]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.10
[0.32.9]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.9
[0.32.8]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.8
[0.32.7]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.7
[0.32.6]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.6
[0.32.5]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.5
[0.32.4]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.4
[0.32.3]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.3
[0.32.2]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.2
[0.32.1]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.1
[0.32.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.32.0
[0.31.4]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.31.4
[0.31.3]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.31.3
[0.31.2]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.31.2
[0.31.1]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.31.1
[0.31.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.31.0
[0.30.5]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.30.5
[0.30.4]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.30.4
[0.30.3]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.30.3
[0.30.2]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.30.2
[0.30.1]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.30.1
[0.30.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.30.0
[0.29.1]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.29.1
[0.29.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.29.0
[0.28.11]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.11
[0.28.10]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.10
[0.28.9]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.9
[0.28.8]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.8
[0.28.7]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.7
[0.28.6]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.6
[0.28.5]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.5
[0.28.4]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.4
[0.28.3]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.3
[0.28.2]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.2
[0.28.1]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.1
[0.28.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.28.0
[0.27.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.27.0
[0.26.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.26.0
[0.25.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.25.0
[0.24.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.24.0
[0.23.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.23.0
[0.22.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.22.0
[0.21.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.21.0
[0.20.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.20.0
[0.19.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.19.0
[0.18.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.18.0
[0.17.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.17.0
[0.16.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.16.0
[0.15.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.15.0
[0.14.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.14.0
[0.13.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.13.0
[0.12.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.12.0
[0.11.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.11.0
[0.10.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.10.0
[0.9.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.9.0
[0.8.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.8.0
[0.7.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.7.0
[0.6.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.6.0
[0.5.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.5.0
[0.4.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.4.0
[0.3.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.3.0
[0.2.0]: https://github.com/jwh3times/LeaseBook/releases/tag/v0.2.0
