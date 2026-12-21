# Source after selecting the exact image. Never override its default user or mount the CA.
docker run --rm --network none --read-only --pull never \
  --mount "type=bind,src=$RUNNER_TEMP/ca-probe,dst=/probe,readonly" \
  --entrypoint /probe "$image" | cmp - infra/certs/supabase-root-2021.crt
