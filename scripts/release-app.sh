#!/usr/bin/env bash
# Sourced by deploy-demo.sh and deploy-prod.sh with errexit and pipefail enabled.
# Each script owns its target's names, identity and admission rules. This file owns the
# order-sensitive part: one exact job execution, then one exact revision.

fail() {
  printf '::error::%s\n' "$*" >&2
  exit 1
}

require_pair() {
  local label=$1 registry_pattern='^ghcr\.io/jwh3times/' digest_pattern='@sha256:[a-f0-9]{64}$'
  if [[ ! "$RUNTIME_IMAGE" =~ ${registry_pattern}leasebook${digest_pattern} ||
        ! "$MIGRATOR_IMAGE" =~ ${registry_pattern}leasebook-migrator${digest_pattern} ]]; then
    fail "The release requires both digest-pinned GHCR $label images from the release owner."
  fi
}

require_identity() {
  local expected=$1 label=$2 principal
  if ! principal=$(timeout 90s az account show --query user.name -o tsv --only-show-errors) ||
    [[ "$principal" != "$expected" ]]; then
    fail "Expected the $label release identity."
  fi
}

require_waits() {
  job_wait=${MIGRATION_WAIT_SECONDS:-2100}
  revision_wait=${REVISION_WAIT_SECONDS:-300}
  poll=${POLL_SECONDS:-15}
  if [[ ! "$job_wait" =~ ^[1-9][0-9]{0,3}$ ]] || (( job_wait > 2100 )); then
    fail "The migration polling limit must be between 1 and 2100 seconds."
  fi
  if [[ ! "$revision_wait" =~ ^[1-9][0-9]{0,2}$ ]] || (( revision_wait > 300 )); then
    fail "The revision polling limit must be between 1 and 300 seconds."
  fi
  [[ "$poll" =~ ^([1-9]|1[0-5])$ ]] || fail "The polling interval must be between 1 and 15 seconds."
}

registry_query="length(properties.configuration.registries[?server == 'ghcr.io' && passwordSecretRef == 'ghcr-pull'] || \`[]\`) == \`1\`"

# require_job <job> <kind>: a single-attempt manual job with nothing in flight.
require_job() {
  local job=$1 kind=$2 job_query active_query job_ready existing
  job_query="$registry_query && properties.configuration.triggerType == 'Manual' && "
  job_query+="properties.configuration.replicaRetryLimit == \`0\` && "
  job_query+="properties.configuration.manualTriggerConfig.parallelism == \`1\` && "
  job_query+="properties.configuration.manualTriggerConfig.replicaCompletionCount == \`1\` && "
  job_query+="properties.configuration.replicaTimeout > \`0\` && properties.configuration.replicaTimeout <= \`1800\`"
  if ! job_ready=$(timeout 90s az containerapp job show --name "$job" \
    --resource-group "$RESOURCE_GROUP" --query "$job_query" -o tsv --only-show-errors) ||
    [[ "${job_ready,,}" != true ]]; then
    fail "Expected a single-attempt manual $kind job with private GHCR access, one replica and a bounded timeout."
  fi

  active_query="[?properties.status != 'Succeeded' && properties.status != 'Failed' && "
  active_query+="properties.status != 'Cancelled' && properties.status != 'Stopped' && properties.status != 'Degraded'].name"
  if ! existing=$(timeout 90s az containerapp job execution list --name "$job" \
    --resource-group "$RESOURCE_GROUP" --query "$active_query" -o tsv --only-show-errors); then
    fail "Could not check the $kind job's existing executions."
  fi
  if [[ -n "$existing" ]]; then
    fail "The $kind job already has a nonterminal execution. Inspect it before retrying."
  fi
}

# The code check-invariants exits with after a complete sweep that found a breach
# (CliExitCodes.InvariantViolated). A crash, a refused connection or a release older than
# that code exits with something else, which proves nothing about the books.
violated=3

# run_job <job> <kind> <az start options...>: returns only after that execution succeeds,
# or with $violated when a verification execution confirmed a breach. Anything else exits.
# Supplying an image to job start replaces the execution container, so callers pass the full
# container contract. Its credential is resolved by the job identity from a secret reference.
# Execution output stays in the target: this log is public.
run_job() {
  local job=$1 kind=$2 execution deadline status= remaining code
  shift 2
  if ! execution=$(timeout 90s az containerapp job start --name "$job" \
    --resource-group "$RESOURCE_GROUP" "$@" --cpu 0.5 --memory 1.0Gi \
    --query name -o tsv --only-show-errors); then
    fail "The $kind job start failed. Inspect its executions before retrying."
  fi
  if [[ "$execution" != "$job"-* || ! "$execution" =~ ^[a-z0-9-]+$ ]]; then
    fail "The $kind job returned no unambiguous execution name. Inspect its executions before retrying."
  fi
  printf '%s execution: %s\n' "${kind^}" "$execution"

  deadline=$((SECONDS + job_wait))
  while (( SECONDS < deadline )); do
    remaining=$((deadline - SECONDS))
    if ! status=$(timeout "${remaining}s" az containerapp job execution show --name "$job" \
      --resource-group "$RESOURCE_GROUP" --job-execution-name "$execution" \
      --query properties.status -o tsv --only-show-errors); then
      fail "The release could not read $kind execution $execution. Inspect it before retrying."
    fi
    case "$status" in
      Succeeded)
        break ;;
      Failed|Cancelled|Stopped|Degraded)
        if [[ "$kind" == verification && "$status" == Failed ]] &&
          code=$(timeout 90s az containerapp job execution show --name "$job" \
            --resource-group "$RESOURCE_GROUP" --job-execution-name "$execution" \
            --query "properties.detailedStatus.replicas[].containers[] | [?name=='verify'].code | [0]" \
            -o tsv --only-show-errors) && [[ "$code" == "$violated" ]]; then
          return "$violated"
        fi
        fail "${kind^} execution $execution ended as $status. Inspect it before retrying." ;;
      Processing|Running|Pending)
        remaining=$((deadline - SECONDS))
        if (( remaining > 0 )); then
          sleep "$((remaining < poll ? remaining : poll))"
        fi ;;
      *)
        fail "${kind^} execution $execution has an unrecognized status. Inspect it before retrying." ;;
    esac
  done

  if [[ "$status" != Succeeded ]] || (( SECONDS >= deadline )); then
    fail "The release timed out waiting for $kind execution $execution. Inspect it before retrying."
  fi
}

run_migration() {
  run_job "$MIGRATOR_JOB_NAME" migration --container-name migrate --image "$MIGRATOR_IMAGE" \
    --env-vars "ConnectionStrings__Migrations=secretref:connectionstrings-migrations" \
      "LEASEBOOK_REQUIRE_VERIFIED_POSTGRES_TLS=true"
}

# Leaves the confirmed revision's name in $revision. Returns 1 only when that exact revision
# had its whole wait and never became ready. Every other doubt exits.
roll_out() {
  local label=$1 deadline remaining ready image
  if ! revision=$(timeout 180s az containerapp update --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
    --image "$RUNTIME_IMAGE" --query properties.latestRevisionName -o tsv --only-show-errors) ||
    [[ "$revision" != "$APP_NAME"--* || ! "$revision" =~ ^[a-z0-9-]+$ ]]; then
    fail "The app update returned no confirmed revision. Inspect the app before retrying."
  fi

  deadline=$((SECONDS + revision_wait))
  while (( SECONDS < deadline )); do
    # Its own limit: a slow answer near the deadline is not a doubt about the revision.
    if ! ready=$(timeout 90s az containerapp show --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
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
      printf 'Ready %s revision: %s\n' "$label" "$revision"
      return
    fi
    remaining=$((deadline - SECONDS))
    if (( remaining > 0 )); then
      sleep "$((remaining < poll ? remaining : poll))"
    fi
  done

  printf '::error::%s\n' "The $label revision $revision did not become ready. Inspect the app before retrying." >&2
  return 1
}
