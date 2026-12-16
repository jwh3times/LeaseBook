#!/usr/bin/env bash
# Sourced by both release jobs with errexit and pipefail enabled.
owner=${GITHUB_REPOSITORY_OWNER,,}
require_private() {
  local package=$1 status visibility
  if ! gh api "users/$owner/packages/container/$package" |
    jq -se --arg name "$package" 'length == 1 and .[0].name == $name and .[0].visibility == "private"' >/dev/null; then
    echo "::error::Could not confirm private package $package."
    exit 1
  fi
  # A registry denial alone cannot distinguish absent and private packages.
  visibility="$RUNNER_TEMP/$package-visibility.json"
  status=$(curl --silent --show-error --max-time 30 --output "$visibility" --write-out '%{http_code}' \
    "https://ghcr.io/token?service=ghcr.io&scope=repository:$owner/$package:pull")
  if ! jq -se --arg status "$status" '
    length == 1 and (.[0].errors | type == "array" and length == 1) and
    (($status == "401" and .[0].errors[0].code == "UNAUTHORIZED") or
     ($status == "403" and .[0].errors[0].code == "DENIED"))
  ' "$visibility" >/dev/null; then
    echo "::error::GHCR did not explicitly deny anonymous pull access to $package (HTTP $status)."
    exit 1
  fi
}
declare -A packages=([runtime]=leasebook [migrator]=leasebook-migrator)
