#!/usr/bin/env bash
# Promotes one approved pair over the release production serves now. Builds nothing.
# A failure after the migration never reverses it: stop, keep the evidence, inspect.
set -euo pipefail
source scripts/release-app.sh

: "${PROD_RELEASE_CLIENT_ID:?Set the expected production release identity}"
: "${RESOURCE_GROUP:?Set the production resource group}"
[[ "${APP_NAME:-}" == lb-prod-app && "${MIGRATOR_JOB_NAME:-}" == lb-prod-migrate &&
   "${VERIFIER_JOB_NAME:-}" == lb-prod-verify ]] ||
  fail "Expected the production app, migration job and verification job."
: "${RUNTIME_IMAGE:?Set the approved runtime image}"
: "${MIGRATOR_IMAGE:?Set the approved migrator image}"
: "${CURRENT_RUNTIME_IMAGE:?Set the runtime image production serves now}"

require_pair production
require_identity "$PROD_RELEASE_CLIENT_ID" production
require_waits

app_query="properties.template.scale.minReplicas >= \`1\` && "
app_query+="$registry_query && properties.configuration.activeRevisionsMode == 'Single' && "
app_query+="properties.configuration.ingress.allowInsecure == \`false\`"
if ! ready=$(timeout 90s az containerapp show --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
  --query "$app_query" -o tsv --only-show-errors) || [[ "${ready,,}" != true ]]; then
  fail "Expected an HTTPS-only production app with private GHCR access, single-revision mode and a running replica."
fi

# Compatibility was rehearsed against this exact release. Any other one is unproven.
if ! serving=$(timeout 90s az containerapp show --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
  --query 'properties.template.containers[0].image' -o tsv --only-show-errors) ||
  [[ "$serving" != "$CURRENT_RUNTIME_IMAGE" ]]; then
  fail "Production does not serve the release this promotion was rehearsed against."
fi

# Both jobs must be usable before the schema changes.
require_job "$MIGRATOR_JOB_NAME" migration
require_job "$VERIFIER_JOB_NAME" verification

run_migration
roll_out production

node scripts/production-probe.mjs https://app.leasebook.io ||
  fail "Production verification failed. The release is NOT accepted. Preserve evidence and inspect before any retry or rollback."

# Inside the network, as the read-only ops role. A bare verb sweeps every organization.
run_job "$VERIFIER_JOB_NAME" verification --container-name verify --image "$RUNTIME_IMAGE" \
  --args check-invariants \
  --env-vars "ConnectionStrings__Default=secretref:connectionstrings-ops" \
    "ASPNETCORE_ENVIRONMENT=Production" "AllowedHosts=app.leasebook.io"
echo "Production release verified."
