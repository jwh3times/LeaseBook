### Changed

- The merging guide now records a `Secret scan` red caused by a GitHub API outage, which a single
  re-run clears. It also records that GitHub refuses to re-run a failed job while the rest of its
  run is still going, so the land script can't wait out a red run; `gh run watch` does.
