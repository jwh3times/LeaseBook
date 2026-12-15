#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf '::error::%s\n' "$*" >&2
  exit 1
}

: "${RESOURCE_GROUP:?Set the demo resource group}"
: "${APP_NAME:?Set the demo app name}"
: "${MIGRATOR_JOB_NAME:?Set the demo migration job name}"
: "${RUNTIME_IMAGE:?Set the reviewed runtime image}"
: "${MIGRATOR_IMAGE:?Set the reviewed migrator image}"

registry_pattern='^ghcr\.io/[a-z0-9][a-z0-9-]*/'
digest_pattern='@sha256:[a-f0-9]{64}$'
if [[ ! "$RUNTIME_IMAGE" =~ ${registry_pattern}leasebook-demo${digest_pattern} ||
      ! "$MIGRATOR_IMAGE" =~ ${registry_pattern}leasebook-demo-migrator${digest_pattern} ||
      "${RUNTIME_IMAGE%/*}" != "${MIGRATOR_IMAGE%/*}" ]]; then
  fail "The release requires both digest-pinned GHCR demo images from the same owner."
fi

migration_wait=${MIGRATION_WAIT_SECONDS:-2100}
if [[ ! "$migration_wait" =~ ^[1-9][0-9]{0,3}$ ]] || (( migration_wait > 2100 )); then
  fail "The migration polling limit must be between 1 and 2100 seconds."
fi

# The initial release must use a preprovisioned, restricted app. Only its image is updated below.
app_query="properties.template.scale.minReplicas == \`0\` && "
app_query+="properties.configuration.ingress.allowInsecure == \`false\` && "
app_query+="(properties.configuration.ingress.external == \`false\` || "
app_query+="(length(properties.configuration.ingress.ipSecurityRestrictions || \`[]\`) > \`0\` && "
app_query+="length(properties.configuration.ingress.ipSecurityRestrictions[?action != 'Allow' || "
app_query+="ipAddressRange == '0.0.0.0/0' || ipAddressRange == '::/0']) == \`0\`))"
if ! restricted=$(timeout 90s az containerapp show --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
  --query "$app_query" -o tsv --only-show-errors) || [[ "${restricted,,}" != true ]]; then
  fail "Expected a restricted HTTPS demo app with zero minimum replicas."
fi

active_query="[?properties.status != 'Succeeded' && properties.status != 'Failed' && "
active_query+="properties.status != 'Cancelled' && properties.status != 'Degraded'].name"
if ! existing=$(timeout 90s az containerapp job execution list --name "$MIGRATOR_JOB_NAME" \
  --resource-group "$RESOURCE_GROUP" --query "$active_query" -o tsv --only-show-errors); then
  fail "Could not check the migration job's existing executions."
fi
if [[ -n "$existing" ]]; then
  fail "The migration job already has a nonterminal execution. Inspect it before retrying."
fi

# Supplying an image to job start replaces the execution container, so pass the full container
# contract. The credential is resolved by the job identity from its configured secret reference.
if ! execution=$(timeout 90s az containerapp job start --name "$MIGRATOR_JOB_NAME" \
  --resource-group "$RESOURCE_GROUP" --container-name migrate --image "$MIGRATOR_IMAGE" \
  --env-vars "ConnectionStrings__Migrations=secretref:connectionstrings-migrations" \
    "LEASEBOOK_REQUIRE_VERIFIED_POSTGRES_TLS=true" --cpu 0.5 --memory 1.0Gi \
  --query name -o tsv --only-show-errors); then
  fail "The migration job start failed. Inspect its executions before retrying."
fi
if [[ "$execution" != "$MIGRATOR_JOB_NAME"-* || ! "$execution" =~ ^[a-z0-9-]+$ ]]; then
  fail "The migration job returned no unambiguous execution name. Inspect its executions before retrying."
fi
printf 'Migration execution: %s\n' "$execution"

deadline=$((SECONDS + migration_wait))
while (( SECONDS < deadline )); do
  remaining=$((deadline - SECONDS))
  if ! status=$(timeout "${remaining}s" az containerapp job execution show --name "$MIGRATOR_JOB_NAME" \
    --resource-group "$RESOURCE_GROUP" --job-execution-name "$execution" \
    --query properties.status -o tsv --only-show-errors); then
    fail "The release could not read migration execution $execution. Inspect it before retrying."
  fi
  case "$status" in
    Succeeded)
      (( SECONDS < deadline )) || break
      az containerapp update --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
        --image "$RUNTIME_IMAGE" --query properties.latestRevisionName -o tsv --only-show-errors
      exit 0 ;;
    Failed|Cancelled|Degraded)
      fail "Migration execution $execution ended as $status. Inspect it before retrying." ;;
    Processing|Running|Pending)
      remaining=$((deadline - SECONDS))
      if (( remaining > 0 )); then
        sleep "$((remaining < 15 ? remaining : 15))"
      fi ;;
    *)
      fail "Migration execution $execution has an unrecognized status. Inspect it before retrying." ;;
  esac
done

fail "The release timed out waiting for migration execution $execution. Inspect it before retrying."
