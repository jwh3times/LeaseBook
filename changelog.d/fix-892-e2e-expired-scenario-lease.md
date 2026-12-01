### Fixed

- The ledger-postings end-to-end tests pass again. They post as a scenario tenant dated today, and
  that tenant's fixture lease ended on 2026-11-30, so every posting after that date was refused for
  having no lease effective on it. That turned the E2E check red on `main` and every branch. The
  tenant's lease is now open-ended, so the tests can't expire, and a scenario test pins it. No seeded
  balance or golden figure changes (#892).
