#!/usr/bin/env bash
# Check the exact public PEM in a running or stopped container, including the shell-free runtime.
set -euo pipefail
container=${1:?Supply the runtime or migrator container}
expected=700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7
docker cp "$container:/app/certs/supabase-root-2021.crt" - | tar -xO | sha256sum -c <(echo "$expected  -")
if [[ -n ${RUNNER_TEMP:-} ]]; then
  image=$(docker inspect --format '{{.Image}}' "$container")
  source scripts/probe-image-ca.sh
fi
