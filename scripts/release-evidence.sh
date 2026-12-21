#!/usr/bin/env bash
set -euo pipefail

# Direct dependencies only. Never accept an absent, skipped or cancelled check.
if [[ $GITHUB_EVENT_NAME != push || $GITHUB_REF != refs/heads/main ||
      $GITHUB_REPOSITORY != jwh3times/LeaseBook || $RELEASE_IMAGES_ENABLED != true ||
      ! $TRIVY_IMAGE =~ ^aquasec/trivy@sha256:[a-f0-9]{64}$ ]] ||
  ! jq -e '
    . as $jobs |
    ["backend", "web", "schema-drift", "migration-check", "load-fixture", "e2e",
     "e2e-stand-in", "secret-scan", "bicep", "dbadmin", "container", "dependency-audit"] |
    all(.[]; $jobs[.].result == "success")
  ' <<< "$CI_RESULTS" >/dev/null; then
  echo "::error::Missing main CI evidence or publication configuration." >&2
  exit 1
fi
