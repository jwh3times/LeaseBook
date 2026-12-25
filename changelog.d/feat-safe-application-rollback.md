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
