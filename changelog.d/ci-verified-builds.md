### Added

- Operators can enable private image publication on main. CI records the runtime and migrator
  digests together only after both images pass source, certificate and vulnerability checks
  on a fresh runner. Publication leaves deployments disabled.

### Fixed

- The runtime and migrator can now read the bundled database certificate as their default
  non-root users.
