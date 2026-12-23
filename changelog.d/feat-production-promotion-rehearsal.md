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
