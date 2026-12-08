### Fixed

- The documentation policy no longer reads as if its seven named `docs/agents/` settings files were every file the shared skills read. It now names them as the settings files the skills write without lifecycle metadata, which `skillSettings` in `scripts/check-docs-policy.mjs` exempts from the metadata and review-date rules, and says the other files the skills read, such as `triage-labels.md` and `merging.md`, are living documents held to both (#896).
