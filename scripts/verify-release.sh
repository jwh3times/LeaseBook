#!/usr/bin/env bash
# Runs on a fresh hosted runner, with no builder or candidate image cache.
set -euo pipefail
source scripts/staging-packages.sh
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]] || {
  echo "::error::Checkout does not match the CI commit." >&2
  exit 1
}
tag="$GITHUB_SHA-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
printf '%s' "$GH_TOKEN" | docker login ghcr.io --username "$GITHUB_ACTOR" --password-stdin

declare -A images=([runtime]="$RUNTIME_IMAGE" [migrator]="$MIGRATOR_IMAGE")
for target in runtime migrator; do
  package=${packages[$target]}
  require_private "$package"
  registry="ghcr.io/$owner/$package"
  image=${images[$target]}
  # The unique build tag is an independent cross-check, never a pull or promotion input.
  checksum=$(docker buildx imagetools inspect --raw "$registry:$tag" | sha256sum)
  [[ "$image" == "$registry@sha256:${checksum%% *}" ]] || {
    echo "::error::Missing or substituted $target digest." >&2
    exit 1
  }
  docker pull --platform linux/amd64 "$image"
  docker image inspect --format '{{json .Config.Labels}}' "$image" |
    jq -e --arg sha "$GITHUB_SHA" --arg source "https://github.com/$GITHUB_REPOSITORY" '
      .["org.opencontainers.image.revision"] == $sha and
      .["org.opencontainers.image.source"] == $source' >/dev/null

  source scripts/probe-image-ca.sh

  archive="$RUNNER_TEMP/$target.tar"
  docker image save "$image" > "$archive"
  docker run --rm --mount "type=bind,src=$archive,dst=/image.tar,readonly" \
    "$TRIVY_IMAGE" image --input /image.tar --scanners vuln --severity HIGH,CRITICAL --exit-code 1 \
    --list-all-pkgs --format json > "$RUNNER_TEMP/$target-scan.json"
  jq -e 'any(.Results[]; (.Packages | type == "array" and length > 0))' "$RUNNER_TEMP/$target-scan.json" >/dev/null
done

# A single scratch image stores the private handoff. No application layers or credentials.
for package in "${packages[@]}" leasebook-releases; do
  require_private "$package"
done
record="$RUNNER_TEMP/record"
mkdir "$record"
jq -n --arg commit "$GITHUB_SHA" --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" \
  --arg runtime "$RUNTIME_IMAGE" --arg migrator "$MIGRATOR_IMAGE" --arg scanner "$TRIVY_IMAGE" \
  '{commit:$commit,run:$run,attempt:$attempt,runtime:$runtime,migrator:$migrator,scanner:$scanner}' > "$record/pair.json"
registry="ghcr.io/$owner/leasebook-releases"
metadata="$RUNNER_TEMP/record-build.json"
printf 'FROM scratch\nCOPY pair.json /pair.json\n' |
  docker buildx build --file - --tag "$registry:$tag" --metadata-file "$metadata" --push "$record"
digest=$(jq -er '."containerimage.digest" | select(test("^sha256:[a-f0-9]{64}$"))' "$metadata")
verify_manifest leasebook-releases "$digest"
echo "pair=$registry@$digest" >> "$GITHUB_OUTPUT"
echo "Verified pair: $registry@$digest" >> "$GITHUB_STEP_SUMMARY"
