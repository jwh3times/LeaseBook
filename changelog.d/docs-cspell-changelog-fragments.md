### Changed

- The docs spell check now covers changelog fragments in `changelog.d/`, so a word cspell does not
  know fails on the pull request that writes it, not later on `main` once the release stamp moves the
  entry into `CHANGELOG.md`, where no CI runs.
