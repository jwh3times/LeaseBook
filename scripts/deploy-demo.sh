#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf '::error::%s\n' "$*" >&2
  exit 1
}

: "${DEMO_RELEASE_CLIENT_ID:?Set the expected demo release identity}"
: "${RESOURCE_GROUP:?Set the demo resource group}"
[[ "${APP_NAME:-}" == lb-demo-app && "${MIGRATOR_JOB_NAME:-}" == lb-demo-migrate ]] ||
  fail "Expected the demo app and migration job."
: "${RUNTIME_IMAGE:?Set the reviewed runtime image}"
: "${MIGRATOR_IMAGE:?Set the reviewed migrator image}"

registry_pattern='^ghcr\.io/jwh3times/'
digest_pattern='@sha256:[a-f0-9]{64}$'
if [[ ! "$RUNTIME_IMAGE" =~ ${registry_pattern}leasebook${digest_pattern} ||
      ! "$MIGRATOR_IMAGE" =~ ${registry_pattern}leasebook-migrator${digest_pattern} ]]; then
  fail "The release requires both digest-pinned GHCR demo images from the release owner."
fi

if ! principal=$(timeout 90s az account show --query user.name -o tsv --only-show-errors) ||
  [[ "$principal" != "$DEMO_RELEASE_CLIENT_ID" ]]; then
  fail "Expected the demo release identity."
fi

migration_wait=${MIGRATION_WAIT_SECONDS:-2100}
revision_wait=${REVISION_WAIT_SECONDS:-300}
if [[ ! "$migration_wait" =~ ^[1-9][0-9]{0,3}$ ]] || (( migration_wait > 2100 )); then
  fail "The migration polling limit must be between 1 and 2100 seconds."
fi
if [[ ! "$revision_wait" =~ ^[1-9][0-9]{0,2}$ ]] || (( revision_wait > 300 )); then
  fail "The revision polling limit must be between 1 and 300 seconds."
fi

# The initial release must use a preprovisioned, restricted app. Only its image is updated below.
registry_query="length(properties.configuration.registries[?server == 'ghcr.io' && passwordSecretRef == 'ghcr-pull'] || \`[]\`) == \`1\`"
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

job_query="$registry_query && properties.configuration.triggerType == 'Manual' && "
job_query+="properties.configuration.replicaRetryLimit == \`0\` && "
job_query+="properties.configuration.manualTriggerConfig.parallelism == \`1\` && "
job_query+="properties.configuration.manualTriggerConfig.replicaCompletionCount == \`1\` && "
job_query+="properties.configuration.replicaTimeout > \`0\` && properties.configuration.replicaTimeout <= \`1800\`"
if ! job_ready=$(timeout 90s az containerapp job show --name "$MIGRATOR_JOB_NAME" \
  --resource-group "$RESOURCE_GROUP" --query "$job_query" -o tsv --only-show-errors) ||
  [[ "${job_ready,,}" != true ]]; then
  fail "Expected a single-attempt manual migration job with private GHCR access, one replica and a bounded timeout."
fi

active_query="[?properties.status != 'Succeeded' && properties.status != 'Failed' && "
active_query+="properties.status != 'Cancelled' && properties.status != 'Stopped' && properties.status != 'Degraded'].name"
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
status=
while (( SECONDS < deadline )); do
  remaining=$((deadline - SECONDS))
  if ! status=$(timeout "${remaining}s" az containerapp job execution show --name "$MIGRATOR_JOB_NAME" \
    --resource-group "$RESOURCE_GROUP" --job-execution-name "$execution" \
    --query properties.status -o tsv --only-show-errors); then
    fail "The release could not read migration execution $execution. Inspect it before retrying."
  fi
  case "$status" in
    Succeeded)
      break ;;
    Failed|Cancelled|Stopped|Degraded)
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

if [[ "$status" != Succeeded ]] || (( SECONDS >= deadline )); then
  fail "The release timed out waiting for migration execution $execution. Inspect it before retrying."
fi

if ! revision=$(timeout 180s az containerapp update --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
  --image "$RUNTIME_IMAGE" --query properties.latestRevisionName -o tsv --only-show-errors) ||
  [[ "$revision" != "$APP_NAME"--* || ! "$revision" =~ ^[a-z0-9-]+$ ]]; then
  fail "The app update returned no confirmed revision. Inspect the app before retrying."
fi

deadline=$((SECONDS + revision_wait))
while (( SECONDS < deadline )); do
  remaining=$((deadline - SECONDS))
  if ! ready=$(timeout "${remaining}s" az containerapp show --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
    --query properties.latestReadyRevisionName -o tsv --only-show-errors); then
    fail "Could not verify readiness for revision $revision. Inspect the app before retrying."
  fi
  if [[ "$ready" == "$revision" ]]; then
    if ! image=$(timeout 90s az containerapp revision show --name "$APP_NAME" \
      --resource-group "$RESOURCE_GROUP" --revision "$revision" \
      --query 'properties.template.containers[0].image' -o tsv --only-show-errors) ||
      [[ "$image" != "$RUNTIME_IMAGE" ]]; then
      fail "The ready revision $revision does not report the selected runtime digest. Inspect the app before retrying."
    fi
    printf 'Ready demo revision: %s\n' "$revision"
    exit 0
  fi
  remaining=$((deadline - SECONDS))
  if (( remaining > 0 )); then
    sleep "$((remaining < 15 ? remaining : 15))"
  fi
done

fail "The demo revision $revision did not become ready. Inspect the app before retrying."
