### Security

- The release App's private key, `RELEASE_APP_PRIVATE_KEY`, is now an environment secret of the
  `release` environment, whose deployment-branch policy admits only `main`, instead of a
  repository secret that a workflow on any branch could read. The `Version` job declares
  `environment: release` to read it; the workflow header and `docs/agents/releases.md` say where
  the key lives and why.
