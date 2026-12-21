### Changed

- Demo releases move from the `staging` GitHub environment to `demo`. Operators must configure
  the dedicated release identity and enable deployment before the next rollout. Each retry
  requires a fresh dispatch from main and a new approval.
- Production deployments now require explicit enablement and a manual dispatch from main.
  Customer staging remains disabled and has no deployment job.
