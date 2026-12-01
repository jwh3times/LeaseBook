### Fixed

- The docs link check no longer fails a pull request or push when the 2008 bank MICR
  specification sheet cited in the MICR research document times out on the runner. Like the FSF
  font-exception FAQ, that one link is now checked by the weekly sweep and skipped on pull requests
  and pushes, so a branch that never touched the document is not turned red by it (#890).
