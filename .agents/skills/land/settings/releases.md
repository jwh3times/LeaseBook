<!-- Generated from settings/releases.md in jwh3times/skills by scripts/build-settings.mjs; edit it there. -->
# Topic: releases

`docs/agents/releases.md` — how a merge becomes a version, and how the changelog records it. Each
setting below is a `##` heading in that file.

## Scheme

- **Read by:** land, records-audit, open-pr
- **Value:** one of
  - `per-merge` — every merge to `main` is tagged with the next version, and the changelog gives
    each merge a dated section for the version it will mint. `Unreleased` stays as an empty
    placeholder between merges.
  - `cut-on-line` — `Unreleased` accumulates each change's entries, whether a workflow tags every
    merge or a maintainer tags releases by hand; a dated section is cut only at a deliberate
    release, which `open-pr` makes when a branch starts a new major or minor line.
  - `stamp-on-tag` — every merge to `main` is tagged with the next version, but no branch names
    one: `open-pr` writes the branch's entries to its own `changelog.d/<branch-slug>.md` fragment, and
    the tag workflow runs `scripts/stamp-changelog.mjs`, which turns each merge's fragments (or,
    with none, its PR title) into its dated section and tags the merge commit. `Unreleased` stays
    as an empty placeholder. Every first-parent commit on `main` is a release, so the repository
    merges with merge commits or squash merges, with rebase merging turned off.
  - `none` — no versions and no changelog sections: `open-pr` skips its release steps.
- **Discover:** the tag workflow (`.github/workflows/version.yml` and the like), the policy at the
  top of `CHANGELOG.md`, how its recent sections line up with the `v*` tags, and the existing `open-pr`
  skill. A tag workflow that runs `stamp-changelog.mjs` means `stamp-on-tag`. No tag workflow and
  no changelog means `none`.

## Skipped tags

- **Read by:** records-audit, open-pr
- **Value:** with `Scheme: per-merge`, what happens to a tag minted by a merge that wrote no
  changelog section (a dependency bot's PR):
  - `backfill` — `open-pr` adds a dated section for it from the tagged merge;
  - `roll up` — its changes are folded into the next section written, and no section is invented
    for it; `open-pr` finds the tags released after the newest section.

  With any other scheme, `none`.

  Under any scheme, may add a bulleted **Ignore** list of three-part tag patterns that predate the
  changelog, each in backticks with `*` as its only wildcard (e.g. `v0.1.*`): with `stamp-on-tag`,
  the value is `none`, a blank line, then ``- **Ignore:** `v0.1.*` ``. `open-pr` leaves the tags it
  matches out of its version baseline, and `records-audit` out of its tags-against-sections check
  (run with `per-merge` and `stamp-on-tag`); with `per-merge`, `open-pr`'s skipped-tags step and
  `scripts/check-changelog.mjs` skip them too. Four-part tags (`v1.0.0.x`) never need one: every
  reader takes only three-part tags.
- **Default:** `backfill` with `Scheme: per-merge`; otherwise `none`.
- **Discover:** tags with no section in `CHANGELOG.md`, and a changelog preamble or archive note
  that names tags predating it (an **Ignore** list for those). Write the heading only for
  `roll up` or an **Ignore** list.

## Version file

- **Read by:** open-pr
- **Value:** the file that holds the current release line (`package.json`, `web/package.json`,
  `VERSION`) in backticks, or `none` with `Scheme: none`. `scripts/next-version.mjs` reads it from
  here, so the tag workflow and the changelog check follow the same file.
- **Default:** `none` with `Scheme: none`; otherwise `package.json`.
- **Discover:** the file the tag workflow reads the line from. Write the heading only when it is
  another file.

## Bump command

- **Read by:** open-pr
- **Value:** the command that sets a new release line, with `<version>` where the new `x.y.0` goes,
  or `edit` when the version file is edited by hand. Running it twice with the same version must
  succeed, since a re-run of `open-pr` sets the same target again.
- **Default:** by the `Version file`:
  - a `package.json` — `npm version <version> --no-git-tag-version --allow-same-version`, run from
    the folder that holds it;
  - any other file — `printf '%s\n' <version> > <file>`;
  - `none` — `none`.
- **Discover:** the existing `open-pr` skill's bump step. Write the heading only when the default does
  not fit.

## Ask before bumping

- **Read by:** open-pr
- **Value:** `always` — confirm every major or minor bump with the user before editing the version
  file; or `when ambiguous` — state the decision and its evidence, and ask only when the evidence
  supports two levels.
- **Default:** `none` with `Scheme: none`, where nothing is bumped. Otherwise there is none: the
  value records how closely the user reviews this repository's releases, so each repository
  writes its own.
- **Discover:** the existing `open-pr` skill. Propose `when ambiguous`.

## Next-version command

- **Read by:** open-pr
- **Value:** `per-merge` only; otherwise `none`. The command that prints the version the next
  merge will mint, as a bare SemVer — the same computation the tag workflow makes.
- **Default:** `node scripts/next-version.mjs` with `Scheme: per-merge`, the canonical script from
  `jwh3times/skills`; otherwise `none`.
- **Discover:** `scripts/next-version.*`, and what the tag workflow runs. Write the heading only
  when the project computes versions some other way.

## Unreleased placeholder

- **Read by:** open-pr
- **Value:** the line `Unreleased` holds when it is empty, or `empty` for a bare heading.
- **Default:** `No unreleased changes.`
- **Discover:** the current `CHANGELOG.md`. Write the heading only when it differs from the
  default.

## Changelog check

- **Read by:** open-pr
- **Value:** `none`, or the command that verifies the changelog for this merge (the local form of a
  changelog CI job), run after the changelog is written.
- **Default:** by `Scheme`, using the canonical script from `jwh3times/skills`:
  - `per-merge` — `node scripts/check-changelog.mjs`;
  - `cut-on-line` — there is none: the value names the paths whose changes need an entry,
    `node scripts/check-changelog.mjs --source <path> [--source <path>]`;
  - `stamp-on-tag` — `node scripts/check-changelog.mjs`, which then never requires a fragment;
    add `--source <path>` for each folder whose changes need one;
  - `none` — `none`.
- **Discover:** changelog jobs in `.github/workflows/` and the scripts they run, and for
  `cut-on-line` and `stamp-on-tag` the folders that hold the product's source. Write the heading
  only for `cut-on-line`, for `stamp-on-tag` with source paths, or when a repository adds a check of
  its own (`&&` it after the default).

## Release commit message

- **Read by:** open-pr
- **Value:** the message for the commit that carries `open-pr`'s own edits, with `<version>` where the
  version goes, or `<summary>` for a short description of the branch.
- **Default:** by `Scheme`:
  - `per-merge` — `docs: update docs and changelog for v<version>`;
  - `cut-on-line` — `docs: update docs and changelog` for a build, and
    `chore(release): cut <version> — <headline>` for a cut, `<headline>` naming the release;
  - `stamp-on-tag` — `docs: update docs and changelog fragment`;
  - `none` — `docs: update docs for <summary>`.
- **Discover:** the subjects of recent commits on `main`. Write the heading only when the
  repository's commit convention rules the default out (no type prefix, say), and name that
  convention.
