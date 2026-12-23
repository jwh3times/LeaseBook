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
: "${RELEASE_COMMIT:?Set the approved release commit}"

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
# Ask the ready revision: after a failed rollout the app's own template already names
# the release that never took traffic.
if ! revision=$(timeout 90s az containerapp show --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
    --query properties.latestReadyRevisionName -o tsv --only-show-errors) ||
  [[ "$revision" != "$APP_NAME"--* || ! "$revision" =~ ^[a-z0-9-]+$ ]] ||
  ! serving=$(timeout 90s az containerapp revision show --name "$APP_NAME" \
    --resource-group "$RESOURCE_GROUP" --revision "$revision" \
    --query 'properties.template.containers[0].image' -o tsv --only-show-errors) ||
  [[ "$serving" != "$CURRENT_RUNTIME_IMAGE" ]]; then
  fail "Production does not serve the release this promotion was rehearsed against."
fi

# Both jobs must be usable before the schema changes.
require_job "$MIGRATOR_JOB_NAME" migration
require_job "$VERIFIER_JOB_NAME" verification

# The schema can be ahead of the serving release, after a failed rollout or a return to an
# older app. Whatever last tried to migrate must be part of this release, or this release
# would run on a schema it was never rehearsed on.
if ! migrated=$(timeout 90s az containerapp job execution list --name "$MIGRATOR_JOB_NAME" \
    --resource-group "$RESOURCE_GROUP" -o tsv --only-show-errors \
    --query 'sort_by(@, &properties.startTime)[-1].properties.template.containers[0].image') ||
  [[ ! "$migrated" =~ ^ghcr\.io/jwh3times/leasebook-migrator@sha256:[a-f0-9]{64}$ ]] ||
  ! timeout 300s docker pull --quiet "$migrated" >/dev/null ||
  ! schema_commit=$(docker image inspect "$migrated" \
    --format '{{index .Config.Labels "org.opencontainers.image.revision"}}') ||
  [[ ! "$schema_commit" =~ ^[0-9a-f]{40}$ ]]; then
  fail "Could not establish which release last migrated production."
fi
git merge-base --is-ancestor "$schema_commit" "$RELEASE_COMMIT" ||
  fail "Production was last migrated by $schema_commit, which this release does not contain."

run_migration
roll_out production

# Until the previous revision is gone, a check from outside could be answered by it.
deadline=$((SECONDS + revision_wait))
until active=$(timeout 90s az containerapp revision list --name "$APP_NAME" \
    --resource-group "$RESOURCE_GROUP" --query '[?properties.active].name' -o tsv --only-show-errors) &&
  [[ "$active" == "$revision" ]]; do
  (( SECONDS < deadline )) ||
    fail "Revision $revision is not the only active one. Inspect the app before retrying."
  sleep 5
done

node scripts/production-probe.mjs https://app.leasebook.io ||
  fail "Production verification failed. The release is NOT accepted. Preserve evidence and inspect before any retry or rollback."

# Inside the network, as the read-only ops role. A bare verb sweeps every organization.
run_job "$VERIFIER_JOB_NAME" verification --container-name verify --image "$RUNTIME_IMAGE" \
  --args check-invariants \
  --env-vars "ConnectionStrings__Default=secretref:connectionstrings-ops" \
    "ASPNETCORE_ENVIRONMENT=Production" "AllowedHosts=app.leasebook.io"
echo "Production release verified."
