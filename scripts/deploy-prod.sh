#!/usr/bin/env bash
# Promotes one approved pair over the release production serves now. Builds nothing.
#
# A failure after the migration never reverses it. What follows depends on what is proven (ADR-062):
#   - The new app is unhealthy, the old one is proven to work on this schema and the books are
#     clean: return to the old one and verify it.
#   - The books are confirmed broken, or a private read answered a visitor: stop production.
#   - Anything else, including any doubt about those two: halt for an operator.
# Both checks that can stop production run before the migration and again before a return.
set -euo pipefail
source scripts/release-app.sh

# Standard output is the release's evidence. Whatever ends this script, it says how.
outcome="production was not changed."
resuming=false
finish() {
  # Production was stopped before this release, so a release that was not accepted leaves it
  # stopped. Left running, it would let the next one through without authorization.
  if [[ "$resuming" == true ]]; then
    stop_revisions "The resumed release was not accepted." || true
  fi
  printf 'Outcome: %s\n' "$outcome"
}
trap finish EXIT

: "${PROD_RELEASE_CLIENT_ID:?Set the expected production release identity}"
: "${RESOURCE_GROUP:?Set the production resource group}"
[[ "${APP_NAME:-}" == lb-prod-app && "${MIGRATOR_JOB_NAME:-}" == lb-prod-migrate &&
   "${VERIFIER_JOB_NAME:-}" == lb-prod-verify ]] ||
  fail "Expected the production app, migration job and verification job."
: "${RUNTIME_IMAGE:?Set the approved runtime image}"
: "${MIGRATOR_IMAGE:?Set the approved migrator image}"
: "${CURRENT_RUNTIME_IMAGE:?Set the runtime image production serves now}"
: "${RELEASE_COMMIT:?Set the approved release commit}"
[[ "${ROLLBACK_PROVEN:-}" == true || "${ROLLBACK_PROVEN:-}" == false ]] ||
  fail "State whether a return to the serving release was proven compatible."

require_pair production
RUNTIME_IMAGE=$CURRENT_RUNTIME_IMAGE require_pair "currently serving"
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
previous=$revision

list_active() {
  timeout 90s az containerapp revision list --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" \
    --query '[?properties.active].name' -o tsv --only-show-errors
}

# A confirmed failure stopped it. Releasing over it would resume processing, so the operator
# who reconciled the books names the exact stopped revision.
active=$(list_active) || fail "Could not read which revisions are active."
if [[ -z "$active" && "${RESUME_REVISION:-}" != "$previous" ]]; then
  fail "Production is stopped at $previous. Reconcile it, then authorize resuming (infra/README.md)."
elif [[ -n "$active" && -n "${RESUME_REVISION:-}" ]]; then
  fail "Production is not stopped. Remove PROD_RESUME_REVISION so it cannot authorize a later resume."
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

# Inside the network, as the read-only ops role. A bare verb sweeps every organization.
sweep() {
  run_job "$VERIFIER_JOB_NAME" verification --container-name verify --image "$1" \
    --args check-invariants \
    --env-vars "ConnectionStrings__Default=secretref:connectionstrings-ops" \
      "ASPNETCORE_ENVIRONMENT=Production" "AllowedHosts=app.leasebook.io"
}

# Ends every replica, so nothing serves, posts or runs a scheduled job. A stopped revision
# keeps its configuration and its logs. Nothing here deletes, restarts or reverses anything.
stop_revisions() {
  local deadline=$((SECONDS + revision_wait)) name
  resuming=false
  outcome="PRODUCTION MAY STILL BE SERVING after a stop that was not confirmed. Stop it by hand now."
  while true; do
    if active=$(list_active); then
      if [[ -z "$active" ]]; then
        outcome="production is stopped. $1 Reconcile and authorize before resuming."
        return 0
      fi
      for name in $active; do
        printf 'Stopping revision: %s\n' "$name"
        timeout 90s az containerapp revision deactivate --name "$APP_NAME" \
          --resource-group "$RESOURCE_GROUP" --revision "$name" -o none --only-show-errors || true
      done
    fi
    if (( SECONDS >= deadline )); then
      printf '::error::%s\n' "Could not confirm that production stopped. It may still be serving. Stop it by hand now." >&2
      return 1
    fi
    sleep "$poll"
  done
}

stop_production() {
  printf '::error::%s\n' "$1 Stopping production." >&2
  stop_revisions "$1" || true
  exit 1
}

# Leaves what the outside check found in $found: 0 healthy, 1 the application is unhealthy,
# anything else unexplained. An exposed private read never gets that far.
check_from_outside() {
  found=0
  node scripts/production-probe.mjs https://app.leasebook.io || found=$?
  if [[ "$found" == 3 ]]; then
    stop_production "$1 exposes private data."
  fi
}

stop_unless_books_clean() {
  sweep "$1" || stop_production "A trust invariant is violated."
}

# Until the other revisions are gone, a check from outside could be answered by one of them.
require_only_active() {
  local deadline=$((SECONDS + revision_wait))
  until active=$(list_active) && [[ "$active" == "$revision" ]]; do
    (( SECONDS < deadline )) ||
      fail "Revision $revision is not the only active one. Inspect the app before retrying."
    sleep "$poll"
  done
}

# A breach that is already there is contained now, also when an earlier stop was not confirmed.
# An unhealthy release is no place to return to, but does not block an urgent fix.
healthy_before=false
if [[ -n "$active" ]]; then
  check_from_outside "The serving release"
  if [[ "$found" == 0 ]]; then
    healthy_before=true
  else
    printf 'The serving release was not healthy before this one.\n'
  fi
  stop_unless_books_clean "$CURRENT_RUNTIME_IMAGE"
else
  sweep "$CURRENT_RUNTIME_IMAGE" ||
    fail "A trust invariant is still violated. Production stays stopped."
  resuming=true
fi

printf 'Previous revision: %s\n' "$previous"
outcome="halted for an operator. The release is NOT accepted. The migration is never reversed. Preserve the evidence and inspect."
run_migration

fault=
if roll_out production; then
  require_only_active
  check_from_outside "Revision $revision"
  case "$found" in
    0) ;;
    1) fault="Revision $revision is unhealthy." ;;
    *) fail "The production checks failed in a way that could not be explained. Inspect before any retry or rollback." ;;
  esac
else
  fault="Revision $revision did not become ready."
  # The previous release still answers, now on the new schema. A return would deploy it again.
  check_from_outside "The serving release"
  [[ "$found" == 0 ]] ||
    fail "The previous release no longer passes the production checks, so it was not deployed again."
fi

if [[ -z "$fault" ]]; then
  stop_unless_books_clean "$RUNTIME_IMAGE"
  resuming=false
  outcome="accepted. Production serves $revision."
  exit 0
fi

printf 'Failed revision: %s\n' "$revision"
printf '::error::%s\n' "$fault" >&2
# The old release checks the books: the new one may be too broken to run its own check.
stop_unless_books_clean "$CURRENT_RUNTIME_IMAGE"
[[ "$healthy_before" == true ]] ||
  fail "The previous release was not healthy before this one, so production was not returned to it."
[[ "$ROLLBACK_PROVEN" == true ]] ||
  fail "The previous release was not proven compatible with the new schema, so production was not returned to it."

# Only the image changes, as in the release itself. The schema stays where it is.
outcome="halted for an operator. $fault The previous release was being put back and is NOT verified. The migration stays applied. Find out what serves."
RUNTIME_IMAGE=$CURRENT_RUNTIME_IMAGE
roll_out returned || fail "The previous release did not become ready either."
require_only_active
check_from_outside "Returned revision $revision"
[[ "$found" == 0 ]] ||
  fail "The previous release did not pass the production checks after the return."
stop_unless_books_clean "$CURRENT_RUNTIME_IMAGE"
outcome="returned to the previous release. $fault Production serves $revision, verified. The migration stays applied."
exit 1
