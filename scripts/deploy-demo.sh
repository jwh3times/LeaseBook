#!/usr/bin/env bash
set -euo pipefail
source scripts/release-app.sh

: "${DEMO_RELEASE_CLIENT_ID:?Set the expected demo release identity}"
: "${RESOURCE_GROUP:?Set the demo resource group}"
[[ "${APP_NAME:-}" == lb-demo-app && "${MIGRATOR_JOB_NAME:-}" == lb-demo-migrate ]] ||
  fail "Expected the demo app and migration job."
: "${RUNTIME_IMAGE:?Set the reviewed runtime image}"
: "${MIGRATOR_IMAGE:?Set the reviewed migrator image}"

require_pair demo
require_identity "$DEMO_RELEASE_CLIENT_ID" demo
require_waits

# The initial release must use a preprovisioned, restricted app. Only its image is updated below.
app_query="properties.template.scale.minReplicas == \`0\` && "
app_query+="$registry_query && properties.configuration.activeRevisionsMode == 'Single' && "
app_query+="properties.configuration.ingress.allowInsecure == \`false\` && "
app_query+="(properties.configuration.ingress.external == \`false\` || "
app_query+="(length(properties.configuration.ingress.ipSecurityRestrictions || \`[]\`) > \`0\` && "
app_query+="length(properties.configuration.ingress.ipSecurityRestrictions[?action != 'Allow' || "
app_query+="ipAddressRange == '0.0.0.0/0' || ipAddressRange == '::/0']) == \`0\`))"
if ! restricted=$(timeout 90s az containerapp show --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
  --query "$app_query" -o tsv --only-show-errors) || [[ "${restricted,,}" != true ]]; then
  fail "Expected a restricted HTTPS demo app with private GHCR access, single-revision mode and zero minimum replicas."
fi

require_job "$MIGRATOR_JOB_NAME" migration
run_migration
roll_out demo
