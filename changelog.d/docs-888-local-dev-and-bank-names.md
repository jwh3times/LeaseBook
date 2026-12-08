### Fixed

- The local-dev runbook, the `docker-compose.yml` header and the `scripts/dev.ps1` and `scripts/dev.sh` help no longer say `up` starts Postgres only: pgAdmin has no Compose profile, so `./scripts/dev.ps1 up` and `docker compose up -d` start it too, and `--profile full` adds the migrator, seed and app. The runbook's services table now lists `pgadmin` (#888).
- The architecture map's note on bank names now matches the code: Accounting's bank balances and the `pm_fees_insufficient` void refusal read each bank's name from Directory through `IBankAccountNames`, and fall back to the chart of accounts' provisioned name only when Directory returns none (#888).
