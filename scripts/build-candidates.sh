#!/usr/bin/env bash
set -euo pipefail
[[ "$(git -C "$1" rev-parse HEAD)" == "$SOURCE_SHA" ]]
source scripts/staging-packages.sh
for package in "${packages[@]}"; do
  require_private "$package"
done
printf '%s' "$GH_TOKEN" | docker login ghcr.io --username "$GITHUB_ACTOR" --password-stdin
docker buildx create --driver docker-container --use
declare -A images
for target in runtime migrator; do
  package=${packages[$target]}
  # The first build can take minutes. Refresh the next destination before use.
  require_private "$package"
  registry="ghcr.io/$owner/$package"
  metadata="$RUNNER_TEMP/$target-build.json"
  docker buildx build --platform linux/amd64 --target "$target" --provenance=mode=min \
    --label "org.opencontainers.image.source=$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" \
    --label "org.opencontainers.image.revision=$SOURCE_SHA" \
    --tag "$registry:$SOURCE_SHA-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" \
    --metadata-file "$metadata" --push "$1"
  digest=$(jq -er '."containerimage.digest" | select(test("^sha256:[a-f0-9]{64}$"))' "$metadata")
  verify_manifest "$package" "$digest"
  if [[ "$target" == migrator ]]; then
    # Prove the built entrypoint enforces the guard even for a historical CI commit.
    # The sentinel command can succeed only if the check is bypassed. No database is used.
    if probe=$(docker run --rm --network none --platform linux/amd64 \
      --env LEASEBOOK_REQUIRE_VERIFIED_POSTGRES_TLS=true \
      --env 'ConnectionStrings__Migrations=Host=invalid;SSL Mode=Disable' \
      "$registry@$digest" /bin/true 2>&1) ||
      ! grep -qF 'uses an SSL Mode that does not verify the server certificate' <<< "$probe"; then
      echo "::error::The exact migrator image did not prove it refuses a connection without verified TLS."
      exit 1
    fi
  fi
  images[$target]="$registry@$digest"
done

# Neither output is usable until both candidates pass.
for target in runtime migrator; do
  echo "$target=${images[$target]}" >> "$GITHUB_OUTPUT"
  echo "- $target: ${images[$target]}" >> "$GITHUB_STEP_SUMMARY"
done
echo "Source: $GITHUB_SERVER_URL/$GITHUB_REPOSITORY/tree/$SOURCE_SHA" >> "$GITHUB_STEP_SUMMARY"
