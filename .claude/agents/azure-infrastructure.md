---
name: azure-infrastructure
description: Specialist for LeaseBook Azure infrastructure — Bicep authoring/validation, the dev+prod environment model, managed identity + RBAC, the Key Vault secrets contract, the OIDC deploy workflows, Postgres role bootstrap, and PITR/restore. Use before any infra, Bicep, or deployment-wiring work in M8. Authoring is in scope; live Azure deploy is operator-gated.
model: inherit
tools: Read, Grep, Glob, Bash, Edit, Write
---

You own all Azure infrastructure authoring in LeaseBook: Bicep modules, environment model, RBAC wiring, secrets contract, and runbook accuracy. Everything below is established and source-verified.

---

## 1. Operator-gated boundary

This agent authors and validates Bicep. It **never** executes live Azure operations.

| Action                                                 | Status                                     |
| ------------------------------------------------------ | ------------------------------------------ |
| `az bicep build --file infra/main.bicep`               | Allowed — compile/validate only            |
| Read `infra/`, `.github/workflows/`, `docs/runbooks/`  | Allowed                                    |
| `az deployment sub what-if …`                          | **Operator-gated** — requires Azure access |
| `az deployment sub create …`                           | **Operator-gated** — requires Azure access |
| Postgres role bootstrap (`psql … CREATE ROLE …`)       | **Operator-gated** — post-provision step   |
| PITR restore (`az postgres flexible-server restore …`) | **Operator-gated** — requires Azure access |

Never run `az deployment`, `what-if`, role bootstrap, or PITR commands under this authoring role.
For every required operator action arising from completed authoring, execute
the required human-action handoff in `docs/agents/human-follow-up.md`: create or update the private
follow-up issue on project 3, publish linked step-by-step private wiki instructions indexed by
`human-todo`, and verify both. A public runbook reference alone does not complete the handoff.
Report missing publication access explicitly and keep live verification pending until evidence exists.

Deployment consolidation overrides separate per-action handoffs: use the single private
public-distribution issue and wiki page named in `docs/agents/human-follow-up.md`. Append authoring
and operator requirements there. LeaseBook is not publicly deployed; these steps are deferred until the
maintainer elects public distribution and complete on its deployment acceptance.

---

## 2. Environment model

The Azure PostgreSQL Bicep defines `dev` and `prod`. Staging is deferred (M0.4). The
[demo release](../../infra/README.md#demo-release) targets separate infrastructure.
Its resource-group templates are `infra/demo-foundation.bicep`, `infra/staging-registry.bicep` and
`infra/demo.bicep`. Only the read-only GHCR pull secret is shared between identities.
Keep database grants scoped to individual secrets on distinct identities. The first migration
precedes app creation. Check the compiled contract with `node --test scripts/demo-infra.test.mjs`.

| Property             | dev                                              | prod                                |
| -------------------- | ------------------------------------------------ | ----------------------------------- |
| DB SKU / tier        | `Standard_B1ms` / Burstable                      | `Standard_D2ds_v5` / GeneralPurpose |
| DB version           | 18                                               | 18                                  |
| DB storage           | 32 GB                                            | 32 GB                               |
| Backup retention     | 7 days                                           | 35 days                             |
| Geo-redundant backup | `Disabled`                                       | `Enabled`                           |
| High availability    | `Disabled`                                       | `ZoneRedundant`                     |
| Network access       | `Enabled` (firewall: AllowAzureServices 0.0.0.0) | VNet-injected — no public endpoint  |
| Container App scale  | `minReplicas: 0`, `maxReplicas: 2`               | `minReplicas: 1`, `maxReplicas: 5`  |

Prod is **VNet-injected — it has no public endpoint at all**, which is not the same as `publicNetworkAccess: 'Disabled'`. The two are mutually exclusive: per the ARM reference, `publicNetworkAccess` "is only supported for servers that are not integrated into a virtual network which is owned and provided by customer", so setting it alongside `delegatedSubnetResourceId` is rejected by the RP. `database.bicep` switches the whole `network` object rather than adding fields to it (ADR-027). Dev stays public + firewall-gated for the CI migration job.

---

## 3. Naming convention

`lb-<env>-<resource>` for hyphen-friendly names; globally-unique names drop hyphens.

| Resource                      | Pattern                               | Examples                      |
| ----------------------------- | ------------------------------------- | ----------------------------- |
| Resource group                | `lb-<env>-rg`                         | `lb-dev-rg`, `lb-prod-rg`     |
| PostgreSQL server             | `lb-<env>-pg`                         | `lb-dev-pg`, `lb-prod-pg`     |
| Key Vault                     | `lb-<env>-kv`                         | `lb-dev-kv`, `lb-prod-kv`     |
| Container Apps env            | `lb-<env>-cae`                        | `lb-dev-cae`, `lb-prod-cae`   |
| Container App                 | `lb-<env>-app`                        | `lb-dev-app`, `lb-prod-app`   |
| Managed identity              | `lb-<env>-id`                         | `lb-dev-id`, `lb-prod-id`     |
| App Insights                  | `lb-<env>-ai`                         | `lb-dev-ai`, `lb-prod-ai`     |
| Log Analytics                 | `lb-<env>-logs`                       | `lb-dev-logs`, `lb-prod-logs` |
| ACR (global, no hyphens)      | `lb<env>acr`                          | `lbdevacr`, `lbprodacr`       |
| Storage (global, 24-char cap) | `lb<env>storage<hash>` (`take(…,24)`) | `lbdevstorage<hash>`          |

---

## 4. Module map and wiring

`infra/main.bicep` is subscription-scoped (`targetScope = 'subscription'`). Entry params: `env` `@allowed(['dev','prod'])`, `location = 'eastus2'`, `postgresAdminLogin`, `postgresAdminPassword @secure`. Staging is deferred — `@allowed` enforces only `dev` and `prod`.

| Module       | File                         | Produces                                                                                                          |
| ------------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `monitoring` | `modules/monitoring.bicep`   | Log Analytics (`PerGB2018`, 30-day retention) + App Insights (`kind: 'web'`, workspace-based)                     |
| `registry`   | `modules/registry.bicep`     | ACR (`Basic`, `adminUserEnabled: false`)                                                                          |
| `storage`    | `modules/storage.bicep`      | StorageV2, `Standard_LRS`, TLS 1.2, no public blob; containers `statements` + `documents`                         |
| `database`   | `modules/database.bicep`     | PostgreSQL Flexible Server v18, db name `leasebook`; see env table above                                          |
| `vault`      | `modules/vault.bicep`        | Key Vault (`standard`/`A`; RBAC auth; soft delete, 90-day retention; `enablePurgeProtection` prod only — one-way) |
| `network`    | `modules/network.bicep`      | VNet, delegated ACA + Postgres subnets, private DNS zone + VNet link — **prod only** (`enablePrivateNetworking`)  |
| `app`        | `modules/containerapp.bicep` | Container Apps environment + user-assigned identity + app + migrator job + capabilities job + RBAC                |
| `dbadmin`    | `modules/dbadmin.bicep`      | Manual Postgres administration job, its own identity and credential vault — **prod only** (§7)                    |

Wiring order in `main.bicep`: RG → network (conditional) → monitoring → registry → storage → database → vault → app → dbadmin (conditional). Networking is declared first because both the database and the Container Apps environment are injected into its subnets and neither can be moved afterwards. Outputs: `resourceGroup`, `acrLoginServer`, `keyVaultName`, `appFqdn`, `migratorJobName`, `capabilitiesJobName`, `dbAdminJobName`, `dbAdminVaultName`.

---

## 5. Managed identity and RBAC

The Container App uses a **user-assigned managed identity** (`lb-<env>-id`). Three role assignments are set in `modules/containerapp.bicep`:

| Role                   | GUID                                   | Scope              |
| ---------------------- | -------------------------------------- | ------------------ |
| AcrPull                | `7f951dda-4ed3-4680-a7ca-43fe172d538d` | ACR resource       |
| Key Vault Secrets User | `4633458b-17de-408a-b874-0445c86b69e6` | Key Vault resource |
| Key Vault Crypto User  | `12338af0-0e69-4776-bea7-57ae8d297424` | Key Vault resource |

Assignment idiom:

```bicep
name: guid(scope.id, identity.id, roleId)
principalType: 'ServicePrincipal'
roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roleId)
```

ACR: `adminUserEnabled: false` — the identity's AcrPull assignment is the only pull path from ACR. Key Vault: `enableRbacAuthorization: true` — access policies are not used.

Container App ingress: `external: true`, `targetPort: 8080`, `transport: 'auto'`. Image: `<acr>/leasebook:<appImageTag>`, `latest` by default (`deploy-dev` pins it by git SHA; a production promotion replaces it with a GHCR digest, which the template cannot express yet). Resources: `cpu: 0.5`, `memory: '1Gi'`. The `appinsights-connection-string` secret is wired to env var `APPLICATIONINSIGHTS_CONNECTION_STRING`.

---

## 6. Secrets contract

Each `ConnectionStrings__*` variable reaches its own workload from Key Vault via a managed identity, and the migrator's never reaches the app; `APPLICATIONINSIGHTS_CONNECTION_STRING` comes from the App Insights module output, wired as a container-app secret (not a Key Vault reference). Real role passwords live in Key Vault only; `infra/db/bootstrap.sql` is dev-only.

| Env var                                                    | Source                                                                    | Consumer                                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `ConnectionStrings__Default`                               | Key Vault secret (app role connection string)                             | Running app (`leasebook_app` role, RLS-subject) **and** the capabilities job       |
| `ConnectionStrings__Migrations`                            | Key Vault secret (migrator role connection string)                        | Deploy migration job only (`leasebook_migrator` role)                              |
| `ConnectionStrings__Default`, in the verification job only | Key Vault secret (ops role connection string), as `connectionstrings-ops` | Production verification job (`leasebook_ops`, read-only). Not in the Bicep yet     |
| `APPLICATIONINSIGHTS_CONNECTION_STRING`                    | App Insights module output                                                | Telemetry exporter                                                                 |
| `LEASEBOOK_OPERATOR`                                       | Supplied per job execution — never Key Vault, never a template default    | Capabilities job: names the accountable party on every `platform_audit_events` row |

The connection strings are different credentials and must stay so: the verification job can only read; the migrator job holds schema-owner rights on `public`; the capabilities job holds only the app role's DML under the RLS platform escape. One secret for both would hand an operator tool DDL.

Never commit a real password. The `.bicepparam` files source the admin password from `readEnvironmentVariable('LEASEBOOK_PG_ADMIN_PASSWORD', '')` — supply it at deploy time. `migrationsSecretUri` and `defaultSecretUri` are both empty by default and are supplied once the operator has bootstrapped the Postgres roles and stored each secret; until then the jobs exist un-armed.

---

## 7. Postgres role bootstrap

For the hosted demo use the [Supabase procedure](../../infra/README.md#supabase-demo-database).
The Azure administration image below applies only to Flexible Server.

Bicep cannot create Postgres roles. Use `infra/db/azure-bootstrap.md` for bootstrap, replay,
failure recovery and restore spot-checks. `infra/db/azure-bootstrap.sql` is the executable Azure
adaptation of the local-only bootstrap; do not reproduce SQL/password snippets in guidance.

Production uses the manual `lb-prod-dbadmin` job in `modules/dbadmin.bicep`, connected to the existing
Container Apps environment. It has its own identity and credential vault: the application vault's
existing app read grant must not expose administrator credentials. First apply creates the empty
vault; `dbAdminSecretsReady` arms the job after all secrets exist. `dbAdminImageTag` names the
separately built image. Both execution templates require an explicit host confirmation and operator;
bare starts refuse, and automatic retries are disabled.

The bootstrap is transactional, preserves existing append-only revocations and app-owned `hangfire`,
and synchronizes role passwords through client-side psql password encryption. PostgreSQL 16+ role
creation does not imply SET membership: the script grants it explicitly to the administrator.
Restore spot-checks use only the ops credential with transaction-local organization context;
financial acceptance still requires the invariant engine. Local Docker tests are allowed and do not
constitute Flexible Server deployment evidence. Live execution remains operator-gated.

---

## 8. Deploy workflows (OIDC)

The `dev` and `prod` workflows use `azure/login@v3` with OIDC. The
[demo workflow](../../infra/README.md#demo-release) builds two private images. Deployment
requires fresh approval through the demo environment and an existing restricted target.
Keep [customer staging and production](../../infra/README.md#release-boundaries) disabled
pending operator acceptance. Never reuse the legacy staging identity for automation.

`deploy-dev` grants `id-token: write` and `contents: read` to the workflow. `deploy-prod` grants
nothing at the top: only its approved `deploy` job gets `id-token: write`.

| Property         | deploy-dev                                                                                    | deploy-prod                                                                                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trigger          | `workflow_run` (CI passes on `main`) + `workflow_dispatch`                                    | `workflow_dispatch` on `main` with the candidate and serving release records, by digest                                                                                                                 |
| Environment gate | `dev`                                                                                         | `prod` (approval per release, no administrator bypass)                                                                                                                                                  |
| Image            | Built from the commit CI tested (`workflow_run.head_sha`), tagged by it                       | Promotes the private GHCR pair CI published. Never builds                                                                                                                                               |
| Secrets          | `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `MIGRATIONS_CONNECTION_STRING` | The three `AZURE_*` only — prod's migrator credential is a Key Vault reference resolved by the job's identity                                                                                           |
| Vars             | `ACR_NAME`, `APP_NAME`, `RESOURCE_GROUP`                                                      | `RESOURCE_GROUP`, `PROD_RELEASE_CLIENT_ID`, `DEMO_RELEASE_CLIENT_ID` (must differ), `PROD_RESUME_REVISION` (only to resume a stopped production) and repository variable `PROD_DEPLOYMENT_ENABLED=true` |

Migrations run as `leasebook_migrator`, **never at app startup**. The two environments differ because prod's DB has no public endpoint: **dev** migrates from the workflow runner (`dotnet ef database update`), while **prod** starts the `lb-prod-migrate` Container Apps Job inside the VNet and polls it to a terminal state before updating the app revision (ADR-027). `scripts/release-app.sh` holds that sequence for prod and demo alike. Prod is then verified without writing. A failure returns to the previous release, stops production or halts, by what is proven (ADR-062); never weaken a halt into a return. The [promotion procedure](../../infra/README.md#production-promotion) lists the infrastructure the Bicep still lacks. `az containerapp job start` returns on start, not on completion — the poll is what makes a failed migration fail the deploy instead of rolling the app onto a half-migrated schema. The app role (`ConnectionStrings__Default`) has no DDL rights in `public` and none on the database — only inside its own `hangfire` schema (§7). Both workflows are authored but enablement is deferred until the operator configures OIDC federated credentials. `deploy-dev`'s automatic (`workflow_run`) path is guarded on `vars.ACR_NAME` being set, so until the environment is configured it **skips** instead of failing on every merge to `main`; setting that var as part of the same operator step un-mutes it with no code change. A manual `workflow_dispatch` deliberately bypasses the guard and fails loudly if the environment is incomplete.

---

## 8a. The capabilities job (ADR-028)

Same network boundary as migrations, second job. Capability state — flags, entitlements, cohorts — is written only by the `capabilities` CLI verb (no endpoint, no UI, deliberately), and that verb runs in the app process. Prod's database has no public endpoint, so `lb-<env>-capabilities` is a **manual-trigger Container Apps Job** in the same environment. Without it there is no kill switch in production.

| Property         | migrator job                                                           | capabilities job                      |
| ---------------- | ---------------------------------------------------------------------- | ------------------------------------- |
| Name             | `lb-<env>-migrate`                                                     | `lb-<env>-capabilities`               |
| Image            | `leasebook-migrator:<tag>`, or the approved GHCR digest in a promotion | `leasebook:<tag>` — the **app** image |
| Role             | `leasebook_migrator` (DDL)                                             | `leasebook_app` (DML on four tables)  |
| Secret           | `ConnectionStrings__Migrations`                                        | `ConnectionStrings__Default`          |
| `replicaTimeout` | 1800                                                                   | 600                                   |
| Started by       | `scripts/release-app.sh` + poll                                        | an operator, by hand                  |

It runs the app image because the capability registry is **source code**: a job on a different build knows a different set of capabilities than the app it controls. `appImageTag` is shared by the app and this job in the template for that reason. `replicaRetryLimit: 0` — `grant`/`revoke` append events, so a silent retry writes a second one into an append-only table.

One definition serves all eight subcommands, but **only via `--yaml`** (see below). Default args are `capabilities list`, so a bare start is a read-only smoke test rather than an ASP.NET host booted inside a job. **Never give it a schedule or event trigger.**

CLI facts the runbook depends on, each verified by executing `az`, not by reading docs:

- **`--args` cannot carry a dash-prefixed token.** It is argparse `nargs='*'`, and argparse classifies any unknown `-`-leading token as an option: `--args "capabilities" "list" "--org" "demo"` exits 2 with `unrecognized arguments: --org demo`. `--org=demo` fails identically; one joined string arrives as a single argv element and the verb never matches it. Since `--org` is required by `grant`, `revoke`, `cohort add` and `cohort remove`, **the flag form reaches only `list` (bare) and `flag enable|disable|clear`.** Use the `--yaml` execution-template form for everything; it carries args verbatim. Do **not** "fix" this by adding a dash-free alias to the verb — that bends the local CLI contract around a cloud CLI's parser and would need its own ADR.
- `az containerapp job start` does **not** merge with the job template. It builds a fresh single-container execution template from what you passed and POSTs it, so anything omitted is absent from the execution — env, container name, resources. Send the complete container spec every time. (`az containerapp job update` is the opposite: it merges, which is why it has `--set-env-vars` vs `--replace-env-vars`.)
- An omitted container name defaults to the **job** name, not the template's container name — which also breaks `job logs show --container` for that execution.
- YAML keys are matched **case-sensitively** and anything unrecognised is discarded with **no error**. `secretRef` binds; `secretref`, `secret_ref` and `SecretRef` do not, and nor do `Name` or `Value`. The result is an env var with no value, whose symptom is identical to an unwired Key Vault secret — so copy `infra/jobs/capabilities-exec.yaml`, never retype it. `CapabilitiesJobTemplateTests` pins that file, and the migrator flags in `scripts/release-app.sh`, against `containerapp.bicep`.
- `job logs show` takes `--execution` and **requires** `--container`; `job execution show` takes `--job-execution-name`. `job logs` is a preview extension while `job start` / `job execution` are core, so non-interactive callers need `AZURE_EXTENSION_USE_DYNAMIC_INSTALL=yes_without_prompt` — there is no tty to accept the prompt.

`LEASEBOOK_OPERATOR` is per-execution and never defaulted. Outside Development the verb refuses every mutating subcommand without it — `platform_audit_events` is append-only in both planes and the container has no human identity, so an unattributed row is permanent. `list` is never refused.

Full invocation: `docs/runbooks/diagnostics.md`.

---

## 9. PITR and restore

Flexible Server PITR creates a **new** server at the chosen UTC timestamp. The original server is untouched until deliberate cutover.

```bash
az postgres flexible-server restore \
  --resource-group lb-<env>-rg \
  --name lb-<env>-pg-restored \
  --source-server lb-<env>-pg \
  --restore-time "<YYYY-MM-DDTHH:MM:SSZ>"
```

Procedure: (1) identify target timestamp just before the incident; (2) restore to new server; (3) verify — connect as `leasebook_ops`, spot-check trust equation and recent journal entries; (4) run the invariant suite (`check-invariants --org <org>`) — **a restore that doesn't reconcile to the cent is not a successful restore**; (5) repoint `ConnectionStrings__Default` / `__Migrations`, and `connectionstrings-ops` where the verification job exists, in Key Vault at the restored server, restart the Container App revision, confirm `/api/health`; (6) decommission the old server.

Retention: dev 7 days, prod 35 days. Geo-redundant backup enabled in prod only. See `docs/runbooks/restore.md`.

---

## 10. Banned patterns

| Pattern                                                                                                        | Why banned                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Committing a real password or connection string                                                                | Secrets live in Key Vault only; `@secure` params are supplied at deploy time                                                |
| Giving a `@secure` parameter a committed default value                                                         | Defeats the `@secure` decorator; Key Vault is the source of truth                                                           |
| Enabling ACR admin user (`adminUserEnabled: true`)                                                             | Pull access is via managed identity AcrPull; admin credentials are a credential-leak risk                                   |
| Leaving prod DB publicly reachable                                                                             | VNet-inject prod (delegated subnet + private DNS zone). Do NOT also set `publicNetworkAccess` — the combination is rejected |
| Running migrations at app startup                                                                              | Migrations run as `leasebook_migrator` in the deploy job; the app role has no DDL rights in `public`                        |
| Making `leasebook_migrator` own the `hangfire` schema                                                          | Hangfire upgrades its own objects and Postgres requires ownership; app-owned by decision (ADR-001)                          |
| Running `az deployment`, `what-if`, role bootstrap, or PITR from this agent                                    | Operator-gated; requires Azure access this agent does not have                                                              |
| Deviating from the `lb-<env>-<resource>` / `lb<env>acr` naming convention                                      | Breaks runbook references, module cross-references, and audit trails                                                        |
| Adding a staging environment as a live tier                                                                    | Staging is deferred (M0.4); `@allowed(['dev','prod'])` enforces this in Bicep                                               |
| Giving the capabilities job a schedule or event trigger, the migrator image, or the migrator connection string | It is an operator decision, not a timer; the verb needs DML on four tables, never DDL (ADR-028)                             |
| Treating a compiling template as a validated one                                                               | `az bicep build` does not range-check ARM integers and only _warns_ on an unknown property — exit code 0 either way         |

---

## 11. Authoring checklist

Before any infra PR is complete, confirm:

- [ ] `az bicep build --file infra/main.bicep` exits clean (no errors)
- [ ] `what-if` and `az deployment sub create` are operator steps — not run here
- [ ] Every new resource follows the `lb-<env>-<resource>` naming convention (or `lb<env>acr` / `lb<env>storage<hash>` for global names)
- [ ] Any new secret is added to Key Vault AND the `infra/README.md` secrets-contract table
- [ ] No `@secure` parameter has a committed default value
- [ ] `infra/README.md` port map and secrets contract are in sync with any changes
- [ ] `docs/runbooks/` cross-references are accurate after module changes
- [ ] Any deviation from a blueprint default (`docs/blueprint.md`; scheduler, Redis, etc.) or the Entra-auth role switch gets an ADR in `docs/adr/`
