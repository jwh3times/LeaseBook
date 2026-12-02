### Changed

- `docs/agents/local-runs.md` no longer says that every red Windows result in the open-pr fast
  checks is the branch's. On a plain Windows checkout it still is. Under an agent harness's
  managed sandbox, rerun the failing check on the same checkout outside the sandbox first: two
  Playwright-driven script tests failed inside one and passed outside it.
