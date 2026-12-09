### Fixed

- The comment on the `Stripe.net` pin in `Directory.Packages.props` no longer names a package or
  API version that goes stale on each patch release: it says the package pins the API version the
  Stripe sandbox adapter sends, which must match the probe's recorded version, and where the runbook
  says how to raise it (#927).
- The triage-label guide now lists the `documentation` label and points at the gate for what it
  means: it marks a Filing drift record, which is ready as filed once it also carries
  `ready-for-agent`.
