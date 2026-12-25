# Infrastructure (Bicep)

Azure infrastructure for `dev`, `prod` and restricted demo bootstrap. The hosted synthetic demo
has a separate public ingress configuration. Customer deployment remains subject to the
consolidated deployment handoff. Local checks such as `az bicep build` do not constitute
deployment acceptance.

## Release boundaries

Run `node --test scripts/customer-environments.test.mjs` to check the dormant
[customer definitions](customer-environments.json). Resource names are logical references.
Each grant resolves only within its target. The plan separates runtime and migration secret
references and limits runtime access to issued statements to read and create. A third reference
holds the read-only ops credential for the verification job alone. The release identity may update
or stop its app and start its migration and verification jobs, but cannot activate a stopped
revision or read secrets.
Keep forwarding off until the single trusted ingress peer is verified (ADR-041).

This check neither applies Bicep nor inspects effective permissions. Before activation, compare
the proposed resource IDs, role assignments including inherited access, proxy configuration and
secret bindings with the plan. Confirm that the three secrets select different database roles.
Verify cross-target denial, host-only sessions, sandbox effects
and private migration from inside the network. Keep both targets disabled pending separate
approvals and record hosted evidence in the deployment handoff.

The following configuration requires separate operator approval and verification. Keep all
deployment switches unset until then. Use environment secrets only for Azure login.

| GitHub environment | Admission on main                           | Release identity scope                   |
| ------------------ | ------------------------------------------- | ---------------------------------------- |
| `demo`             | Manual dispatch, opt-in and required review | Existing demo app and migration job only |
| `customer-staging` | Successful push CI only, disabled           | Separate staging app and jobs only       |
| `prod`             | Approval per release, disabled              | Separate production resources only       |

1. Drain old runs before changing concurrency groups. Disable the old staging switch. Keep
   the old environment protected until its federation, credentials and demo grants are revoked.
   Never reuse the old subject. Verify denial from old runs before allowing automation.
2. Protect each environment with a main-only branch rule, exclude tags and disable administrator
   bypass. Require reviewers for demo and prod. Create a different Entra application per row.
   Trust only the exact GitHub environment subject for that row, for example
   `repo:jwh3times/LeaseBook:environment:demo` and
   `repo:jwh3times/LeaseBook:environment:customer-staging` for name-based subjects.
   Verify the actual subject format, issuer `https://token.actions.githubusercontent.com`
   and audience `api://AzureADTokenExchange`. Reject wildcard, shared or branch-only trust.
   Environment subjects alone do not restrict events. Protect workflow edits and review every
   job able to request these identities.
3. Scope each release principal to app read/update and revision read on its own app, and job
   read/start and execution read on its own migration job, and its verification job where it has one.
   The customer targets also grant revision deactivate, which a stop needs. Demo does not need it.
   Exclude inherited cross-target writes, role assignment, vault access and provisioning.
   Use separate resource groups, workload identities, databases, vaults, wrapping keys, storage,
   sessions, queues, telemetry and mail. Restrict staging access by identity. Use only synthetic
   data and sandbox integrations.
4. Run `node --test scripts/deploy-demo.test.mjs` offline. With separate authorization, verify
   new logins, denied cross-target operations and reviewer enforcement before retiring the old
   login. Stop on any unexpected grant. Record the evidence before enabling releases.

There is no hosted staging deployment workflow. The proposed main push CI job must require successful
checks before calling `node scripts/release-target.mjs customer-staging` with its login client
ID as `RELEASE_CLIENT_ID`, independently verified `STAGING_RELEASE_CLIENT_ID` and
`DEMO_RELEASE_CLIENT_ID`, and explicit `CUSTOMER_STAGING_DEPLOYMENT_ENABLED=true`.
Never invoke the demo script from that job. The [production job](#production-promotion) requires
repository variable `PROD_DEPLOYMENT_ENABLED=true`. Keep it off pending production acceptance.

## Private CI release record

Publication is off by default. It grants no deployment access. After operator approval, prepare
the [private image packages](#prepare-private-image-access) and a third private GHCR package
called `leasebook-releases` for the record. Grant this repository Actions write access to all
three. Keep the record out of the demo pull account. Verify anonymous denial, prevent changes
to visibility during publication and retain the three digests together.

Set repository variable `RELEASE_TRIVY_IMAGE` to an independently reviewed
`aquasec/trivy@sha256:<64 lowercase hex digits>`. Enable `RELEASE_IMAGES_ENABLED=true` only
after confirming the scanner can retrieve its vulnerability database. Disable the switch to
stop future builds. No customer or demo switch is required.

1. Only a main push can enter the two package-writing jobs in [CI](../.github/workflows/ci.yml).
   Both npm dependency trees must pass audit at high severity. Backend restore enforces NuGet audit
   warnings as errors. CI also requires schema drift, blank database migration, accounting,
   tenant isolation, seed invariants, browser and accessibility checks, secret scanning,
   infrastructure compilation and container checks. Missing or skipped evidence blocks publication.
2. The builder publishes candidate tags tied to the commit, run and attempt. A failure can leave
   individual private images. Never promote a candidate tag or a builder output.
3. A fresh runner matches both manifests to the build digests and pulls by digest. It verifies
   the repository and revision labels, reads the bundled certificate as each default user,
   and scans each exported image with Trivy. A failed scan, absent package inventory or high
   or critical finding stops publication. The scanner receives only the read-only archive.
4. Take the `leasebook-releases@sha256:…` reference from a successful CI summary. Verify
   the manifest by digest with private read access. Its scratch image contains `/pair.json`
   with the commit, run, attempt, scanner and both fully qualified image references. Compare
   these to the successful main run. Reject an incomplete record or any substituted digest.
   If a run fails or is cancelled, discard its outputs and repeat the entire run. A new attempt
   cannot reuse the previous attempt's tags.

Keep both hosted read-only CA mounts until the exact
non-root images and their verified TLS connections have been accepted separately.

### Synthetic staging rehearsal

The optional final step of `verify-pair` runs only with repository variable
`STAGING_REHEARSAL_ENABLED=true` and a successful publication above. Leave both switches off
until approved. This step has no Azure login and never enables hosted staging. CI serializes
verification runs. The command also locks the local target for the duration of the run.

The command matches the published digest, commit, run, attempt and images to the current build.
It creates a disposable internal Docker network with a fresh PostgreSQL database and no published
ports. Only a clean exit from the exact migrator container permits seeding and startup. A probe
trusts a temporary HTTPS certificate and checks the web app root, readiness, fixture sign-in, access denials,
cross-organization isolation, a charge on the ledger, a stored owner statement and cutover
through correction and sign-off. A final invariant check covers all fixture organizations.
The job summary records the execution and serving container IDs on success. A timeout, failed
check, cleanup failure or missing result blocks acceptance. Discard the run even if a private
record was already published.

To exercise the same target locally from the repository root with Bash, Docker, Node 26 and
OpenSSL, first confirm the disabled result. Then use local image IDs from a trusted checkout.

```bash
STAGING_REHEARSAL_ENABLED=false node scripts/staging-rehearsal.mjs
docker pull postgres:18
docker pull "$(awk '/^FROM node:/ {print $2}' Dockerfile)"
docker build --target migrator -t leasebook-local:rehearse-migrator .
docker build --target runtime -t leasebook-local:rehearse-runtime .
STAGING_REHEARSAL_ENABLED=true \
  RUNTIME_IMAGE=$(docker image inspect --format '{{.Id}}' leasebook-local:rehearse-runtime) \
  MIGRATOR_IMAGE=$(docker image inspect --format '{{.Id}}' leasebook-local:rehearse-migrator) \
  node scripts/staging-rehearsal.mjs --local
```

Local results carry `local: true`. They cannot establish registry provenance, hosted identity,
ingress or traffic routing. Never use them to authorize a hosted rollout.

## Production promotion

[**Deploy (prod)**](../.github/workflows/deploy-prod.yml) promotes a published pair and builds
nothing. Dispatch it from `main` with two release records by digest: the candidate, and the one
production serves now. There is no emergency option. An urgent fix takes the same path.

**Before approval** the `prepare` job, which has no Azure identity:

1. Admits a record only if its commit, run and attempt match a successful main push run whose
   staging rehearsal step passed. A skipped rehearsal counts as untested. The candidate must also
   match the digests in that run's own rehearsal result, which GitHub keeps for 90 days. Build an
   older candidate again.
2. Rehearses the promotion below with both exact pairs.
3. Writes the approval brief to the run summary: both releases by digest, changes, test evidence,
   migration risk and rollback choice. A migration is marked for review unless it only adds tables,
   or columns an existing row can satisfy. The brief also lists what the rehearsal saw change on
   existing tables. A change to a migration already in production stops the run.

**After approval** the `deploy` job stops unless the run is a first attempt with exactly one
approval, the `prod` environment still has a required reviewer, a branch rule and no administrator
bypass, and both records still match what was presented. The sole maintainer may approve their own
release. Then [the script](../scripts/deploy-prod.sh):

1. Confirms the revision taking traffic is the release the rehearsal started from, and that the last
   release to run the migration job is part of this one. The schema can be ahead of the app after a
   failed rollout. It refuses a [stopped production](#resume-a-stopped-production).
2. Runs the checks in steps 5 and 6 on the serving release. **Starting a release can therefore stop
   production**, when they confirm a breach that is already there. An unhealthy serving release does
   not block a fix, but is no longer something to return to.
3. Runs the migration job inside the network and waits for that exact execution to succeed.
4. Updates the app, confirms the ready revision reports the approved digest, and waits until it is
   the only active one.
5. Checks HTTPS, health, readiness (which includes the database), private endpoints and closed
   registration from outside. It never signs in or posts. A failure counts against the app only when
   it lasts a minute.
6. Runs `check-invariants` for every organization inside the network as the read-only ops role.

Any failure or uncertainty leaves the release unaccepted, and a migration is never reversed.
Execution logs stay in Azure because the workflow log is public. When public registration is built,
add its route to the probe's list.

### When a promotion fails

The last line of the run summary starts with `Outcome:`. Above it are the executions and revisions to
inspect. A run that was killed may have no such line: treat it as halted.
[ADR-062](../docs/adr/ADR-062-failed-release-response.md) holds the reasons.

| Outcome                            | What happened                                                                                                            | What to do                                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `production was not changed`       | A check before the migration refused the release                                                                         | Fix what the error names and dispatch again                                                                                                 |
| `returned to the previous release` | The new app did not become ready or was unhealthy. The books were clean, and the previous release serves and is verified | Fix forward with a new release. The migration stays applied, so the new release must contain this one                                       |
| `halted for an operator`           | Something was uncertain, or a return was not proven safe                                                                 | Inspect the named execution and revision. Find out what serves before changing anything                                                     |
| `production is stopped`            | A trust invariant is violated, a private endpoint answered a visitor, or a resumed release was not accepted              | [Reconcile and authorize](#resume-a-stopped-production)                                                                                     |
| `PRODUCTION MAY STILL BE SERVING`  | The same, but Azure did not confirm the stop                                                                             | Stop it now: `az containerapp revision deactivate` for every active revision, then list them again. Disable ingress if one will not go away |

The return is offered only when no migration in the release needs review and the rehearsal returned
this exact pair from each kind of fault. The approval brief says which applies. Private endpoints and
the books are checked before a return and again after it. The return is tried once. Promoting the
same images again does not restart a revision that never became ready.

### Resume a stopped production

A stop ends every replica, so no one can sign in and no scheduled job runs. Stopped revisions keep
their configuration, and their logs stay in the workspace for its retention period. Export the logs
before that ends. Never delete a revision or correct posted rows in place.

1. Read the failed verification execution's logs. Record each organization and invariant it names, or
   the endpoint that was exposed.
2. Establish the cause and what else it touched. For an exposure, establish which records were read.
3. Reconcile every affected book to the cent. A bare start of `lb-prod-verify` must succeed. If the
   books cannot be made clean without the app, use the
   [restore procedure](../docs/runbooks/restore.md) and decide what happens to later activity.
   The script checks with the stopped release's own image. It therefore cannot resume from a
   violation only new code clears, such as
   [I8](../docs/runbooks/diagnostics.md#diagnosing-a-nightly-sweep-event-1200--1201).
4. Record the evidence and the decision to resume in the deployment record.
5. Resume in one of two ways:
   - **With a fixed release**, which an exposure always needs. Set variable `PROD_RESUME_REVISION` on
     the `prod` environment to the app's latest ready revision, which a refused promotion names, then
     promote the fix over the release that revision runs. The script checks the books again before it
     migrates. A release that is not accepted is stopped again. Remove the variable after the run,
     whatever its outcome: it authorizes one resume, and a promotion over a running production
     refuses to start while it is set.
   - **With the same release**, when the cause was not in it. An operator, not the release identity,
     runs `az containerapp revision activate` for that revision. Then run
     `node scripts/production-probe.mjs https://app.leasebook.io` and start `lb-prod-verify` again.

**Before setting `PROD_DEPLOYMENT_ENABLED`** the operator must also provide what the Bicep does not
yet:

- Private GHCR access through `ghcr-pull` on the app and on the migration, verification and
  capabilities jobs. The template still uses ACR. The capabilities job runs the serving image, so
  without this access it cannot start after a promotion, and production has no kill switch.
- Image parameters that accept a digest. `appImageTag` can only name an ACR tag, so applying the
  template after a promotion would replace the promoted image.
- A manual, single-attempt `lb-prod-verify` job with its own identity, a timeout of at most 30
  minutes and a `connectionstrings-ops` secret for `leasebook_ops`. Its template must run
  `check-invariants`. A promotion sends its own image and arguments, but a bare start uses the
  template's.
- The `app.leasebook.io` hostname and certificate on the app, and that name in `AllowedHosts`. The
  probe reads that address.

Set variables `RESOURCE_GROUP` and `PROD_RELEASE_CLIENT_ID` on the environment, and
`DEMO_RELEASE_CLIENT_ID` where this job can read it. The script checks the
migration and verification jobs before it migrates, but not the capabilities job.
The first installation has no serving release to promote over, so it is a separate operator procedure.
It must run `lb-prod-migrate` with a published migrator digest, which the first promotion reads back.
Install a release whose `check-invariants` exits 3 on a violation. Over an older one the recovery
rehearsal fails, and where that is skipped a violation halts instead of stopping production.

### Promotion rehearsal

The rehearsal builds a disposable internal network with PostgreSQL over verified TLS, installs the
serving release in Production mode with synthetic books, and then:

1. Runs the candidate's migrator and requires a clean exit from that exact container.
2. Refuses lost rows and any change to an append-only table. Other removed or rewritten columns, and
   new rules on existing tables, go to the approver: they can be the second half of an expand and
   contract change.
3. Runs the serving release's own journeys, writes included, on the new schema. They cover sign-in,
   permissions, isolation, posting, statements and onboarding import, not every write path. A release
   that shipped no journeys runs the current checkout's, and the brief says so.
4. Starts the candidate and runs the production checks above against it.
5. Requires every table to be unchanged by those checks, except the Data Protection keyring.
6. Runs [the deployment script](../scripts/deploy-prod.sh) itself against the same containers, with
   the candidate made to fail at startup, then at readiness, then with its web app missing. Each time
   the serving release must come back, pass the checks and leave the books unchanged.
7. Replaces the candidate with a host that answers private endpoints and is unhealthy too. Then breaks
   the books during a migration whose app also fails to start. Each time production must stop, keep
   its evidence and refuse the next release.

Steps 6 and 7 are skipped when step 2 left something for the approver, because no automatic return is
offered then. They take several minutes.

To run it locally, pull the PostgreSQL and Node images as for the
[staging rehearsal](#synthetic-staging-rehearsal). Build each pair from a trusted checkout of its
commit, label the runtime images, then pass image IDs. The serving runtime's label selects which
journeys to run. The deployment script reads both labels, so the candidate's commit must contain the
serving one and this checkout must have both.

```bash
docker build --target runtime --label "org.opencontainers.image.revision=$(git rev-parse HEAD)" \
  -t leasebook-local:candidate-runtime .
docker build --target migrator -t leasebook-local:candidate-migrator .
# Repeat at the serving commit as leasebook-local:current-runtime and current-migrator.
id() { docker image inspect --format '{{.Id}}' "leasebook-local:$1"; }
CURRENT_RUNTIME_IMAGE=$(id current-runtime) CURRENT_MIGRATOR_IMAGE=$(id current-migrator) \
  RUNTIME_IMAGE=$(id candidate-runtime) MIGRATOR_IMAGE=$(id candidate-migrator) \
  node scripts/production-rehearsal.mjs
```

A failure names its phase. In `compatibility` the serving release was never replaced. Split the
schema change: expand first, and remove the old structure in a later release. In `recovery` the
message shows how the deployment script ended. Local results carry
`local: true` and never authorize a hosted release.

## Demo release

[ADR-061](../docs/adr/ADR-061-private-staging-images.md) amends
[ADR-060](../docs/adr/ADR-060-hosted-demo-deployment.md). The [manual workflow](../.github/workflows/deploy-demo.yml)
builds the runtime and the migration job from a successful push run of **CI** on `main`.
The demo keeps the existing Azure resource names and file paths. The synthetic demo is a
dataset provisioned separately. The dev ACR workflow is independent.

### Prepare private image access

1. The package owner prepares `ghcr.io/jwh3times/leasebook` and
   `ghcr.io/jwh3times/leasebook-migrator`. For a missing package use a scratch image with
   a harmless marker from a fresh directory, tagged `setup`. Keep project files and credentials
   out of that directory. Confirm both packages are private, deny anonymous pulls and grant
   this repository write access under Manage Actions access. Freeze visibility during releases.
2. Give a dedicated GitHub account read access to only these two packages. Store its expiring
   classic token with only `read:packages` in the demo vault as `ghcr-pull`. Use an approved
   secret transfer, never a command argument or template parameter. Pass only the account login
   as `registryUsername`. The build uses its own workflow token.
3. After the [foundation](#restricted-demo-infrastructure) and secret exist, preview
   `infra/staging-registry.bicep` in incremental mode. Expect just two Key Vault Secrets User
   grants on `ghcr-pull`. After operator approval, apply and verify the scope and principal
   of each assignment. The token stays in registry configuration, outside container environment
   variables. Verify private pulls for both workloads before retiring a rotated token.

### Build and approve

1. Dispatch **Release to demo** from `main` with the numeric CI run ID. Leave `deploy`
   unchecked for the first installation. Both packages must pass authenticated visibility
   and anonymous denial checks before either upload. The workflow checks the uploaded
   manifests by SHA-256 and exercises the migrator TLS guard without contacting a database.
   If a check fails, inspect both packages before retrying. Keep the deployed digests for
   cold starts and rollback.
2. For subsequent deployments, first protect the `demo` GitHub environment with required
   reviewers and a main-only branch rule. Configure the scoped Azure OIDC trust for this
   environment, secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` and variables
   `RESOURCE_GROUP` and `DEMO_RELEASE_CLIENT_ID` (independently verified application ID).
   Set `DEMO_DEPLOYMENT_ENABLED=true` only when the restricted app and job are ready.
   Request deployment at dispatch. A retry requires a new dispatch and approval.
3. Before approving, inspect both private digests in the summary, their source revision,
   contents and [database certificates](#supabase-demo-database). Verify the app has restricted
   HTTPS ingress, single revision mode and zero minimum replicas. The manual job needs one
   replica and completion, no retries and a timeout of at most 30 minutes. Both workloads
   need the GHCR pull reference and separate verified-TLS database connections. After approval,
   the workflow checks both packages are still private before Azure login and migration.
   Only confirmed migration success permits the app update. The workflow
   checks that the ready revision reports the reviewed runtime digest.
4. Record the migration execution ID, image digests, revision and hosted verification evidence.
   If a migration start or status is ambiguous, inspect that job and its executions before retrying.
   Before rolling back to a prior digest, verify it works with the migrated schema. Ingress changes
   and first exposure follow the operator procedure after restricted verification.

The demo workflow does not create resources, configure GitHub environments, seed the database or
change ingress. The provisioning and secure seeding procedures must be reviewed before operator use.

### Restricted demo infrastructure

All three entry points target a dedicated resource group in East US 2. Compile and check their
release settings locally with `node --test scripts/demo-infra.test.mjs` from the repository root
(requires Azure CLI with Bicep installed). Provisioning and first migration are operator steps.
Use incremental deployments. Omitting a resource or a grant on a later apply does not revoke it.

1. `infra/demo-foundation.bicep` creates the Consumption environment, two managed identities,
   a vault with a Data Protection wrapping key and private Blob containers. Use its `vaultName`
   output to store `connectionstrings-default` (runtime) and `connectionstrings-migrations`
   (schema owner) separately after role bootstrap. Both require `SSL Mode=VerifyFull`.
2. Reapply the foundation with `grantDatabaseAccess=true` after both secrets exist. Verify the
   runtime can read only its own connection and use the wrapping key. The migrator can read only
   its own connection. Wait for grant propagation before provisioning workloads.
3. Verify authenticated pulls by digest using the read-only account. Supply the
   64 hexadecimal characters of the approved `migratorDigest` to `infra/demo.bicep`, along with
   the registry account login in `registryUsername` and the verified single-hop ingress CIDR in `ingressProxyNetwork`. Omit `runtimeDigest` on the first
   apply. This creates the manual job without starting it. Follow the reviewed bootstrap procedure
   to run and verify that exact execution before creating the first app. Stop on any ambiguous
   outcome. The normal release script requires an existing app, so it cannot bootstrap this step.
4. After migration succeeds, include the matching `runtimeDigest` to create the restricted app.
   Use `resourceGroupName`, `appTarget` and `migratorJobName` for the workflow variables above.
   Use the release workflow for subsequent image changes. Reapplying infrastructure with stale
   digests can roll back the app outside the migration gate.
5. Verify from inside the environment using the internal HTTPS hostname. The app forwards to
   port 8080 and trusts only the configured proxy network. Verify host filtering, client addresses,
   key persistence and sign-in after scale-to-zero. Public ingress needs separate approval.

The foundation deployer needs permission to create a custom role and assign it. Only the runtime
identity receives Blob read and create (`add/action`) on the `statements` container. The role grants
no overwrite or delete access. Check for broader inherited grants. Shared keys and anonymous Blob
access are disabled. The demo sets `Reporting__RequireBlobStorage=true` so missing
`Reporting__ArtifactStorageAccount` or `AZURE_CLIENT_ID` fails startup. Configuring an account also
selects Blob storage. Otherwise local runs use `Reporting:ArtifactDirectory` or a temporary directory,
even if an Azure client ID is present. Existing local files are not copied.

After secure seeding and the first migration, issue a synthetic owner statement. Download the issued
copy again after restart and after scale-to-zero. Compare SHA-256 hashes and verify access to the
same artifact from a fresh replica. Confirm the migrator has no Blob grant and the runtime has no
access to `documents`. Keep ingress restricted until the live checks pass.

### Adding a second demo hostname

The restricted bootstrap template cannot restore a public binding. Do not reapply it for a
hostname change. Keep automatic rollout disabled. Rehearse with a disposable database first.
Every live step requires separate operator approval.

1. Save a timestamped, access-controlled snapshot of the serving revision and traffic weights,
   both immutable image digests, ingress visibility and rules, TLS bindings and certificate IDs,
   exact allowed hosts, verified proxy peers and hop limit. Include DNS targets, TTLs, proxy flags,
   ownership records, redirects, DNSSEC and mail records. Record identities, database and storage
   references, key wrapping and both read-only CA mounts. Omit credentials and cookie values.
   Compare with the accepted deployment record and stop on unexplained drift.
2. First deploy and verify hostname-bound sign-in on the apex alone through the approved release
   process. Expect one fresh sign-in for older sessions. Capture this verified revision and its
   traffic assignment as the rollback target. An older build sharing the keyring ignores the
   hostname on a copied ticket. Exclude such builds from both overlap and rollback.
3. Keep the apex serving. Verify control of the new name and prepare its managed certificate and
   DNS-only route to the same ingress. Preserve the existing binding and HTTPS enforcement.
   Add the new exact hostname to the captured semicolon-separated `AllowedHosts` list. For example,
   `example.com;demo.example.com` admits those two names. Keep required probe hosts. Do not widen
   proxy trust or accept a forwarded host. Reject a preview that changes unrelated settings.
4. Verify the certificate and HTTPS readiness on both names, a fresh MFA login on each, and
   isolation of sessions and pending sign-ins. Check the same organization and stored statement
   digest. Confirm an unknown host fails and only measured ingress peers supply client addresses.
   Keep the apex route until independent acceptance. Do not redirect sensitive links.
5. On failure restore the captured routing and TLS bindings, allow for DNS caches, then restore
   the original host list on the hostname-bound revision from step 2. Confirm apex readiness,
   fresh sign-in and rejection of a copied second-host session again,
   compare the statement digest and recheck mail, DNSSEC and redirects. Retire only the new
   records and binding. Do not reseed, migrate or replace the database, keyring or artifact store.

### Accept the demo independently

Run the [local replay](#supabase-demo-database) before scheduling a live change. It starts a
Production host on loopback with verified TLS, enrolls the disposable admin and issues one
local PDF. With the first process gone, it tests the demo name alone and then rehearses
rollback. The local certificate, process restart and file store cover only the local path.

For a separately approved hosted check, keep the previous route available until all checks pass.

1. Record the serving revision, target organization, journal count and latest date, and the
   identifier and SHA-256 of a previously issued PDF from the accepted deployment evidence.
   Capture the [rollback configuration](#adding-a-second-demo-hostname). Stop on drift.
2. Wait for the serving revision to show zero replicas without probing the app. From an external
   client using public DNS, request the demo name directly over HTTPS. Verify the certificate
   chain and name without overrides or redirects. Record UTC times, wake latency and a running
   replica. Require HTTP 200 with `{"status":"ok"}` at `/api/health` and HTTP 200 with
   `status: Healthy` at `/api/health/ready`. An already warm revision leaves wake unproven.
3. In a clean browser profile block the apex on that client. Check that sign-in requires a fresh
   MFA challenge and opens the expected demo books without requests to the apex. Verify staff
   cannot download through the owner portal. Retrieve the existing object through approved
   read-only access and match its PDF signature and digest. Never render, deliver or retry to
   replace missing evidence. Remove and verify removal of any temporary access.
4. Repeat the [database checks](#supabase-demo-database) and the independent invariant sweep
   below. Require the same journal count and latest date, one clean organization, the expected
   artifact visible as staff, and zero rows with a different organization or a missing or
   denied persona. With `LEASEBOOK_ORG_ID` set and `ARTIFACT_ID` holding the issued UUID,
   run the following on a fresh ops connection. Require the recorded key followed by three
   zero counts in the last result. Keep the key private.

   ```bash
   psql -X -W -v ON_ERROR_STOP=1 -v artifact_id="$ARTIFACT_ID" -f infra/db/verify.sql
   ```

5. On any failure or incomplete evidence, hold the apex and follow the rollback in step 5 above.
   Repeat HTTPS, MFA, artifact, isolation and book checks on the restored route. Escalate if
   recovery cannot be verified. Record pass or stop, including the local failed-route drill,
   revision, timings and sanitized comparisons in the restricted deployment record. Keep secrets,
   session data and documents out of logs. Releasing the apex requires separate approval.

### Supabase demo database

**Local replay.** From the repository root with Docker, OpenSSL, Node and the .NET SDK available
(Git Bash on Windows), run `dotnet tool restore`, `dotnet restore src/LeaseBook.Web`, then
`node --test infra/db/supabase.test.mjs`. The disposable Supabase PostgreSQL 17 server listens only
on loopback. The test uses generated credentials and a temporary TLS certificate, applies the real
migrations, exercises the Production demo command and a local cutover fixture, and checks invariants
and isolation. It forces a one-cent reconciliation mismatch to verify rollback. It also introduces bad
grants and disables forced row security inside that disposable server to test the verifier.
PostgreSQL 18 remains the normal development and CI target.

**Hosted first install (operator approval required).** Use a dedicated, empty demo project.
Changing ownership of `public` and revoking API access would disrupt a shared project. Disable
the [Data API](https://supabase.com/docs/guides/api/securing-your-api) and enforce SSL in the project.
Use the provider's [connection details](https://supabase.com/docs/guides/database/connecting-to-postgres)
and trusted CA for the chosen endpoint. Confirm PostgreSQL 17 and permission to install `pg_trgm`
and `btree_gist` in `public`. Stop if either extension already lives elsewhere.

**Demo database certificate.** Download the [Supabase CA](https://supabase.com/docs/guides/platform/ssl-enforcement)
from Database Settings and compare it with `infra/certs/supabase-root-2021.crt`. For endpoints
using this root, include the following in **both** demo connection strings, including the runtime
connection used for provisioning. The path is inside the images. Host-side `psql` uses the
downloaded file instead.

```text
SSL Mode=VerifyFull;Root Certificate=/app/certs/supabase-root-2021.crt
```

Both images carry the public certificate outside the system trust store. Before promotion, run
`bash scripts/check-demo-ca.sh <container>` for each candidate container (running or stopped).
The copy check pins the PEM bytes. CI also runs a static probe in each image under its default
user with no certificate mount. A directory without traversal permission can pass the copy
check and fail this read. Verify the endpoint with the matching CA and hostname separately.
If the issuer changes, stop, verify the replacement against the provider's download, update the
certificate and check's SHA-256 together, and rebuild both images before switching connections.
Keep hostname verification enabled.

1. Use a clean Bash session with PostgreSQL 17 `psql`. Select the direct connection, or the session
   pooler for IPv4. Both use port 5432. Export `PGHOST`, `PGUSER` (the project administrator login)
   and `PGSSLROOTCERT` (trusted CA path). Independently export `LEASEBOOK_CONFIRM_HOST` and
   `LEASEBOOK_CONFIRM_USER` from the approved target. The shared pooler needs the project suffix
   on the login, including for each workload. Omit the suffix from SQL role names.

   ```bash
   unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS PGPASSWORD
   export PGDATABASE=postgres PGPORT=5432 PGSSLMODE=verify-full PGCONNECT_TIMEOUT=15
   psql -X -W -c '\conninfo'
   ```

2. Check the reported host, login, database and TLS before running the following once. Use the
   administrator password at connection time, then enter and confirm distinct generated passwords
   from the approved secret store for migrator, runtime and ops, in order. The client hashes them
   with SCRAM. Keep credentials out of SQL, command arguments, logs and evidence.

   ```bash
   psql -X -W -f infra/db/supabase-bootstrap.sql
   ```

   Expect `COMMIT`. The transaction refuses pre-existing application roles. If the connection
   drops, inspect the roles, schema owners and extension locations before retrying. Retry only on
   a confirmed empty target after rollback. Never drop a role or reset an existing project to
   clear a failure. Rotate credentials separately if the transaction committed.

3. Verify separate logins with the same endpoint and CA. Store only the runtime and migration
   connections in their respective demo secrets with the certificate settings above. Ensure each
   container trusts the issuer before enabling deployment. Keep ops credentials outside both workloads.
   Apply migrations only through the reviewed manual job. After terminal success set `PGUSER`
   to the ops login and run the read-only checks below. Expect `COMMIT`. Stop on any discrepancy.

   ```bash
   psql -X -W -f infra/db/supabase-verify.sql
   ```

4. After [approved synthetic seeding](#provision-the-hosted-demo), export `LEASEBOOK_ORG_ID` for each known fixture in turn and run
   `psql -X -W -v ON_ERROR_STOP=1 -f infra/db/verify.sql` as ops. Compare journal counts with the
   fixture. Verify allowed and denied organization and persona reads and `check-invariants --all`
   through the reviewed operator path before publication. Never run the development seeder there.
   Record sanitized outcomes, including hosted version, route and extension checks. Local evidence
   cannot establish the hosted provider grants, TLS chain or session pooler behavior.

### Provision the hosted demo

Use only after operator approval, migration and role verification on the empty, dedicated demo
database. Keep ingress restricted. Run the reviewed runtime image from a trusted operator host.
The CLI starts no web server. Never use `seed --org demo` or a development password here.

1. Set `DEMO_IMAGE` to the approved runtime image by digest. Supply `ConnectionStrings__Default`
   from the runtime secret through the approved secret manager. Use database `postgres`,
   `SSL Mode=VerifyFull` and an issuer trusted inside the image. Leave migration credentials out.
   Independently set `HostedDemo__ExpectedEndpoint` to the approved host and port
   (`hostname:5432`) and `HostedDemo__ExpectedUser` to the complete runtime login, including the
   project suffix for a session pooler. Export all three settings. PostgreSQL must report the
   effective role `leasebook_app`.
2. Verify the operator address independently and set `DEMO_ADMIN_EMAIL`. The account is marked
   confirmed without email delivery. Generate a unique single-line password in the secret manager
   (24–1024 characters with uppercase, lowercase, digit and symbol). Replace
   `<secure-password-source>` below with its stdout command. Disable shell tracing and keep the
   password out of arguments, environment variables, logs and files.

   ```bash
   set -o pipefail
   <secure-password-source> | docker run --rm -i \
     -e ASPNETCORE_ENVIRONMENT=Production -e Auth__EnforceAdminMfa=true \
     -e ConnectionStrings__Default -e HostedDemo__ExpectedEndpoint -e HostedDemo__ExpectedUser \
     "$DEMO_IMAGE" provision-demo --email "$DEMO_ADMIN_EMAIL"
   ```

3. Expect exit zero and `Hosted demo verified.` The initial run creates the demo organization,
   administrator and synthetic books together. Any invariant violation rolls that transaction back.
   Global Identity roles can remain. Repeating the command checks the original administrator,
   current password and books without resetting credentials or replaying entries. Another
   organization or a different administrator stops the command. On failure keep ingress restricted,
   check the target and credentials and investigate the database state before retrying.
4. Run the independent sweep below and require a clean result for one organization. Use
   `01923000-0000-7000-8000-0000000d3110` for the ops check in step 4 above. Enroll administrator
   MFA on first restricted sign-in and verify access before promotion.

   ```bash
   docker run --rm -e ASPNETCORE_ENVIRONMENT=Production -e ConnectionStrings__Default \
     "$DEMO_IMAGE" check-invariants --all
   ```

## Layout

- `demo-foundation.bicep`, `staging-registry.bicep` and `demo.bicep` — resource-group entry points for the
  [restricted demo environment](#restricted-demo-infrastructure).
- `main.bicep` — subscription-scoped entry point: creates the resource group and wires the modules.
- `modules/` — `monitoring` (Log Analytics + App Insights), `registry` (ACR), `database`
  (PostgreSQL Flexible Server 18), `vault` (Key Vault, RBAC), `storage` (blobs), `network` (VNet,
  delegated subnets, private DNS zone — prod only), `containerapp` (managed identity + Container Apps
  environment + app + migrator job + capabilities job, with AcrPull / Key Vault Secrets User RBAC).
- `modules/dbadmin.bicep` — production-only manual Postgres administration job, dedicated identity
  and credential vault; uses the existing Container Apps environment and VNet.
- `db/Dockerfile`, `db/admin.sh`, `db/azure-bootstrap.sql`, `db/verify.sql` — separately built
  administration image and its bootstrap/read-only verification actions.
- `jobs/dbadmin-bootstrap-exec.yaml`, `jobs/dbadmin-verify-exec.yaml` — complete execution templates
  with explicit target and operator; the verification template supplies only ops access.
- `migrator/entrypoint.sh`, `migrator/require-verified-postgres-tls.sh` — the production migrator's
  fail-closed TLS preflight; the entrypoint launches `efbundle` only after the check passes.
- `env/dev.bicepparam`, `env/prod.bicepparam` — per-environment parameters.
- `jobs/capabilities-exec.yaml` — the execution template an operator copies to run a capability
  command in production. Pinned against `modules/containerapp.bicep` by
  `CapabilitiesJobTemplateTests`; copy it rather than retyping it, because the CLI silently discards
  any key whose casing it does not recognise.
- `db/azure-bootstrap.md` — how the operator creates the three Postgres roles and the app-owned
  `hangfire` job-storage schema (Bicep can't). Both are prerequisites, not optional: the app fails at
  startup if the `hangfire` schema is missing, because the runtime role cannot create it itself.

## Naming convention

`lb-<env>-<resource>` for hyphen-friendly resources (`lb-dev-rg`, `lb-dev-pg`, `lb-dev-kv`,
`lb-dev-cae`, `lb-dev-app`, `lb-dev-id`, `lb-dev-ai`, `lb-dev-logs`). Globally-unique,
hyphen-averse names compress to `lb<env>acr` (ACR) and `lb<env>storage<hash>` (storage).

## Validate / deploy

```bash
az bicep build --file infra/main.bicep
LEASEBOOK_PG_ADMIN_PASSWORD=... az deployment sub what-if \
  --location eastus2 --template-file infra/main.bicep --parameters infra/env/dev.bicepparam
LEASEBOOK_PG_ADMIN_PASSWORD=... az deployment sub create \
  --location eastus2 --template-file infra/main.bicep --parameters infra/env/dev.bicepparam
```

## Secrets contract

The [restricted demo environment](#restricted-demo-infrastructure) uses these Key Vault references.

| Secret                         | Consumer                                 | Reference                                                         |
| ------------------------------ | ---------------------------------------- | ----------------------------------------------------------------- |
| `connectionstrings-default`    | Runtime only                             | `ConnectionStrings__Default`                                      |
| `connectionstrings-migrations` | Migration job only                       | `ConnectionStrings__Migrations`                                   |
| `ghcr-pull`                    | Registry configuration on both workloads | `passwordSecretRef` only, outside container environment variables |

The following table covers `dev` and `prod`.

The app reads configuration from environment variables supplied by Container Apps, each referencing
a Key Vault secret (resolved via the app's managed identity):

| Env var                                                    | Source                                                                      | Used by                                                                                            |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `ConnectionStrings__Default`                               | Key Vault secret (app role) — `SSL Mode=VerifyFull`                         | the running app (RLS-subject); the capabilities Container Apps Job                                 |
| `ConnectionStrings__Default`, in the verification job only | Key Vault secret `connectionstrings-ops` (ops role) — `SSL Mode=VerifyFull` | the production verification job **only**, read-only; [not in the Bicep yet](#production-promotion) |
| `ConnectionStrings__Migrations`                            | Key Vault secret (migrator role) — `SSL Mode=VerifyFull`                    | the migrator Container Apps Job **only** (prod); the deploy runner in dev                          |
| `APPLICATIONINSIGHTS_CONNECTION_STRING`                    | App Insights (module output)                                                | telemetry exporter                                                                                 |
| `AllowedHosts`                                             | app setting, supplied at deploy time                                        | ASP.NET Core host filtering (`HostFilteringMiddleware`)                                            |
| `LEASEBOOK_OPERATOR`                                       | supplied per job execution                                                  | the capabilities job — names the accountable party on every audit row                              |
| `DataProtection__KeyVaultKeyUri`                           | Key Vault key (module output)                                               | wraps the Data Protection keyring (ADR-041)                                                        |
| `PGPASSWORD`                                               | Dedicated `lb-prod-dbadmin-kv` / `postgres-admin-password`                  | Administration bootstrap only                                                                      |
| `LEASEBOOK_MIGRATOR_PASSWORD`                              | Dedicated vault / `postgres-migrator-password`                              | Bootstrap role password                                                                            |
| `LEASEBOOK_APP_PASSWORD`                                   | Dedicated vault / `postgres-app-password`                                   | Bootstrap role password                                                                            |
| `LEASEBOOK_OPS_PASSWORD`                                   | Dedicated vault / `postgres-ops-password`                                   | Bootstrap and read-only restore spot-check                                                         |
| `ForwardedHeaders__Enabled`                                | app setting, supplied at deploy time                                        | whether to honour `X-Forwarded-*` from the ingress (ADR-041)                                       |
| `ForwardedHeaders__KnownNetworks__0`                       | app setting, supplied at deploy time                                        | the ingress network, CIDR — required when the above is `true`                                      |

**Every connection string must carry `SSL Mode=VerifyFull`.** Npgsql's default is
`SSL Mode=Prefer`, which negotiates TLS and then accepts whatever certificate it is handed —
encrypted, but authenticating nobody, so anyone on the network path can present their own certificate
and read the credential. Azure Database for PostgreSQL Flexible Server presents certificates that
chain to public CAs, so no `Root Certificate` parameter is needed. The executable guards accept
Npgsql's two certificate-verifying modes (`VerifyCA` and `VerifyFull`) and reject a missing or
non-verifying mode; `VerifyFull` remains the deployment contract because it also verifies the server
name. The host performs that check outside Development when either string is present. Dev's migration
workflow runs the same preflight before `dotnet ef`, and the production migrator image runs it before
`efbundle`, so every execution path enforces the certificate-verification minimum rather than merely
documenting it.

The migrator string is the one that decides this. Production application traffic stays inside the
VNet, but dev migrations run from a GitHub-hosted runner across the public internet carrying the
schema-owner credential — the only credential that can rewrite the schema, over the only path nobody
controls. Set it on the `MIGRATIONS_CONNECTION_STRING` repository secret too, not just on the vault
secrets.

The connection strings are **different credentials and must stay so**: the migrator job holds
schema-owner rights on `public`, the capabilities job holds only the app role's DML under RLS's
platform escape, and the verification job can only read. Pointing them at one secret would hand an
operator tool DDL.

`LEASEBOOK_OPERATOR` is deliberately not stored in Key Vault and not defaulted in the template. It
identifies a person, per invocation, and `platform_audit_events` is append-only in both planes — a
baked-in value would be a permanent, plausible-looking lie. The verb refuses every mutating
subcommand without it outside Development; see the capability control section below.

Real role passwords live in Key Vault only; `infra/db/bootstrap.sql` dev passwords are dev-only.

`AllowedHosts` in `appsettings.Production.json` ships as an empty placeholder — the real deploy must
set it to the production hostname(s), semicolon-separated, as a Container Apps app setting / env var.
Include `app.leasebook.io`, the address a [promotion](#production-promotion) checks.

Two more settings follow that same supplied-at-deploy-time pattern (ADR-041):

`DataProtection__KeyVaultKeyUri` is wired from the vault module's output, so a full `main.bicep` apply
sets it. It wraps the Data Protection keyring, which persists to Postgres either way — so the app
starts without it, and logs a Production startup warning naming what is missing.
Keyring persistence is configured by the host; no `DataProtection__Durable` attestation is needed.

`ForwardedHeaders__Enabled` ships **false** and must stay false until the ingress network is named in
`ForwardedHeaders__KnownNetworks__0` (CIDR). Enabling it without naming anything is refused at
startup rather than accepted, because the framework would then trust only loopback and quietly ignore
the ingress. The app logs a Production startup warning while it is off. **First-apply step:** set both
together, then confirm the auth rate limit partitions per client by exercising it from two distinct
source addresses — the deployed topology is the only place that can be checked.

## Production networking

Prod's PostgreSQL Flexible Server is **VNet-injected: it has no public endpoint at all.** This is not
the same as "public access disabled" — the two are mutually exclusive. Per the ARM reference,
`publicNetworkAccess` "is only supported for servers that are not integrated into a virtual network
which is owned and provided by customer", so a VNet-injected server has no such property to set and
the resource provider rejects the combination. `database.bicep` therefore switches its whole
`network` object on `delegatedSubnetResourceId` rather than adding fields to it.

`network.bicep` (deployed only when `enablePrivateNetworking` is `true`) provides the VNet, both
subnets, the `privatelink.postgres.database.azure.com` private DNS zone, and the VNet link:

| Range          | Purpose                                                               |
| -------------- | --------------------------------------------------------------------- |
| `10.40.0.0/22` | VNet                                                                  |
| `10.40.0.0/23` | Container Apps — delegated to `Microsoft.App/environments`            |
| `10.40.2.0/27` | PostgreSQL — delegated to `Microsoft.DBforPostgreSQL/flexibleServers` |
| `10.40.2.32`+  | Unallocated; reserved for future private endpoints (Key Vault, ACR)   |

Both subnets are larger than the documented minimums (`/27` for a workload-profiles Container Apps
environment, `/28` for Postgres) on purpose: an ACA revision change temporarily doubles address
demand, the PITR runbook stands a restored server up alongside the original, and **a subnet cannot be
grown once resources exist in it.** The headroom is free before the first apply and unobtainable
after it. The ranges are parameters in `env/prod.bicepparam` — change them there, before first apply.

The Container Apps environment declares `workloadProfiles` explicitly in **both** environments. The
environment type decides whether the subnet delegation is legal (workload profiles v2 _requires_
delegation to `Microsoft.App/environments`; legacy Consumption-only _forbids_ any delegation), and
environment type cannot be changed in place.

Dev stays public + firewall-gated (Allow Azure Services) so its CI migration job can reach the server
from a GitHub-hosted runner.

## PostgreSQL extensions

`database.bicep` sets the Flexible Server `azure.extensions` allowlist to `btree_gist,pg_trgm` before
the migrator runs. Directory search creates `pg_trgm`; the effective-dated lease constraints create
`btree_gist` so PostgreSQL can combine organization/tenant/unit equality with date-range overlap in
one exclusion constraint. Keep this allowlist synchronized with every `CREATE EXTENSION` migration.

## Production migrations

For bootstrap and restore spot-checks, use the [administration job procedure](db/azure-bootstrap.md).
`dbAdminSecretsReady` defaults to false until its dedicated vault is populated; `dbAdminImageTag`
pins the separately pushed image. Main outputs `dbAdminJobName` and `dbAdminVaultName` (empty outside
production private networking). The job is manual with a 600-second timeout and zero retries.
The app has no administration-vault grant, and the administration identity has no app-vault grant.

Local verification: `python scripts/test-dbadmin.py` builds and runs the image against disposable
PostgreSQL 18 with TLS, including a non-superuser administrator, replay, rollback, RLS scoping and
password-log checks. CI runs the same test. Live execution remains operator-gated.

A GitHub-hosted runner cannot reach a server with no public endpoint, so prod migrations do **not**
run from the workflow host. `deploy-prod.yml` builds nothing. It starts the `<prefix>-migrate`
**Container Apps Job** inside the same environment with the approved migrator digest, and polls it to
a terminal state before updating the app revision ([Production promotion](#production-promotion)). The job reads `ConnectionStrings__Migrations` as a Key Vault
reference resolved by the shared user-assigned identity, so the migrator credential never enters the
workflow environment — `MIGRATIONS_CONNECTION_STRING` is not required for prod. The job arms
`LEASEBOOK_REQUIRE_VERIFIED_POSTGRES_TLS`; the image entrypoint refuses a missing, ambiguous, or
non-verifying SSL mode before `efbundle` can open the schema-owner connection. Local Compose leaves
that switch off because its disposable database intentionally does not serve TLS.

Local verification: `python scripts/test-migrator-tls-guard.py` exercises accepted, missing, weak and
ambiguous modes plus the entrypoint's before-bundle ordering without Azure or real credentials. CI
runs the same test and the architecture suite pins both the deployed template and per-execution
override to the armed guard.

Polling is load-bearing: `az containerapp job start` returns when the _start_ succeeds, not when the
migration finishes. Without it, a failed migration looks like a successful deploy and the new app
revision rolls on top of a half-migrated schema. The job sets `replicaRetryLimit: 0` — a failed
migration may have applied part of a batch, so it is inspected by a human, never retried blindly.

See [ADR-027](../docs/adr/ADR-027-prod-private-networking-and-migration-job.md).

## Production capability control

The same network boundary produces a second job. Feature flags, entitlements and cohorts are written
only by the `capabilities` CLI verb (ADR-028) — there is no endpoint and no UI, deliberately — and
that verb runs inside the app process. With no public endpoint there is no shell into the prod
network, so `lb-<env>-capabilities` is a manual-trigger Container Apps Job in the same environment.
Without it, "roll out and roll back without a deploy" is not delivered and the kill switch cannot be
reached.

Three things differ from the migrator job, and each is deliberate. The images are the ones the Bicep
declares today: a promotion overrides the migrator's with a GHCR digest.

|            | migrator job                                       | capabilities job                                                         |
| ---------- | -------------------------------------------------- | ------------------------------------------------------------------------ |
| Image      | `leasebook-migrator:<sha>` (EF bundle)             | `leasebook:<sha>` — the **app** image; the verb lives in `LeaseBook.Web` |
| Role       | `leasebook_migrator` (DDL on `public`)             | `leasebook_app` (DML on the four platform tables)                        |
| Started by | `deploy-prod.yml`, then polled to a terminal state | an operator, by hand, during a rollout or an incident                    |

The app image is used because the capability **registry is source code**: a job built from a different
commit knows a different set of capabilities than the app it is being used to control. `appImageTag`
is therefore shared by the container app and this job in the template — but nothing re-pins the job
after a `deploy-prod` revision update, so the runbook reads the image off the running app instead of
trusting the template.

One job definition serves all eight subcommands, but **only through the `--yaml` execution-template
form**. The `--args` flag is an argparse `nargs='*'` list and argparse treats any unknown token
starting with `-` as an option, so `--args "capabilities" "list" "--org" "demo"` exits 2 with
`unrecognized arguments: --org demo`. `--org` is required by `grant`, `revoke`, `cohort add` and
`cohort remove`, so four of the eight are unreachable that way; `--yaml` carries them verbatim. The
runbook documents that one form only, rather than a short form that silently misbehaves on exactly the
arguments an incident needs.

The job carries no schedule and no event trigger, and must not grow one — a capability flip is a
decision, never a timer. Its default args are `capabilities list`, so a bare start is a read-only
smoke test rather than an ASP.NET host booted inside a job.

**The full operator invocation lives in [`docs/runbooks/diagnostics.md`](../docs/runbooks/diagnostics.md)**,
including the traps a first attempt will hit: `az containerapp job start` does not merge with the job
template (anything omitted from an execution template is simply absent — env, container name,
resources), an omitted container name defaults to the _job_ name, and a misspelled YAML key is
swallowed into `additionalProperties` with no error.

## What the first prod `what-if` / apply must prove

CI compiles every template, but a compile cannot see whether a deployment is _correct_. The
following are unverified by construction and must be checked on the first real deployment — none of
them will fail the build, and several fail silently at deploy and only surface later.

| Check                                                                                                                                                                                        | Why a compile cannot catch it                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The ACA environment comes up as workload profiles (v2) and accepts the `Microsoft.App/environments` delegation**                                                                           | Environment type and subnet delegation must agree; both compile either way. Highest-risk item.                                                                                                                                                                                                                                                                                                  |
| **The RP accepts the `network` object** (`delegatedSubnetResourceId` + `privateDnsZoneArmResourceId`, no `publicNetworkAccess`)                                                              | Matched to the documented rule, but confirmed only by reference text, not an apply.                                                                                                                                                                                                                                                                                                             |
| **DNS resolves end to end** — the app resolves `lb-prod-pg.postgres.database.azure.com` to a private IP                                                                                      | Azure no longer validates VNet-link presence at server creation. A missing or wrong link is **silent** at deploy and fails at first connect.                                                                                                                                                                                                                                                    |
| **The address plan does not overlap** anything the operator already runs                                                                                                                     | Compile has no view of existing networks, hubs, or VPNs.                                                                                                                                                                                                                                                                                                                                        |
| **The migrator job's first execution** — private GHCR pull from inside the VNet, Key Vault reference resolution, and Postgres reachability                                                   | Nothing has ever run this job, and the Bicep still declares ACR.                                                                                                                                                                                                                                                                                                                                |
| **The `azure.extensions` configuration accepts `btree_gist,pg_trgm` before migrations run**                                                                                                  | Bicep validates the resource shape but only the PostgreSQL resource provider confirms the server parameter and extension availability.                                                                                                                                                                                                                                                          |
| **`az containerapp job start` returns a usable execution name**                                                                                                                              | `scripts/release-app.sh` polls only the name the start prints, and stops when that name is missing or unexpected. Untested against production.                                                                                                                                                                                                                                                  |
| **`:latest` does not exist in ACR** — no workflow ever pushes it; `deploy-dev` tags only by git SHA, and prod promotes GHCR digests                                                          | Both image tags default to `latest` in the template, so the first apply creates an app revision and two jobs pointing at a tag that is not there. Pass real tags to the first `az deployment sub create`, or accept that no image resolves until a real one is set.                                                                                                                             |
| **The capabilities job's first execution** — the app image booting as a one-shot CLI, `ConnectionStrings__Default` resolving, and the verb reaching the platform tables under `app.platform` | Nothing has run the app image with a CLI verb in Azure. Run the bare (`capabilities list`) form first: it is read-only and proves pull, secret resolution and reachability in one go.                                                                                                                                                                                                           |
| **A per-execution override reaches the container intact**                                                                                                                                    | The CLI sends an execution template built only from what was passed; whether the RP merges the remainder from the job template is not documented. Every invocation sends the complete container spec, so each is correct either way — confirm which happens before anyone shortens one.                                                                                                         |
| **Re-applying the template does not roll the app back** — `appImageTag` now drives the container app's image as well as the job's, and it defaults to `latest`                               | An `az deployment sub create` that does not pass the currently-deployed tag rewrites the app revision to that default. The hazard is not new (the image was previously hardcoded `:latest`), but it is now a parameter, so pass the running tag explicitly on any re-apply. A promoted GHCR digest cannot be passed this way: do not re-apply after a promotion until the template accepts one. |
| **`--cpu` / `--memory` on a per-execution override** — `scripts/release-app.sh` passes them; the CLI sets `resources` only when they are given                                               | Unverified whether the RP falls back to the job template's resources when an execution template omits them. Passing them makes the question moot for the migrator, and the capabilities runbook's YAML includes them for the same reason.                                                                                                                                                       |
| **Role assignments have propagated before the first job execution**                                                                                                                          | `dependsOn` orders ARM's _creation_ of the AcrPull and Key Vault Secrets User assignments, not Entra's propagation of them, which can lag minutes. A first execution shortly after deployment can fail to pull or to resolve its secret; wait and re-run before investigating.                                                                                                                  |

Ordering note: Key Vault is created empty by this template and the Postgres roles do not exist until
the [role bootstrap](db/azure-bootstrap.md) runs, so `migrationsSecretUri` defaults to empty and the
migrator's secret wiring is omitted until it is supplied. The first prod deployment therefore
succeeds without it; store the secret, pass the URI, redeploy. This un-mutes itself — no code change.

### Deliberate omissions

- **No private endpoint on Key Vault; both vaults stay on the public endpoint.** Access is gated by
  Entra RBAC rather than by network reachability: the vaults are RBAC-mode only (no access policies),
  the app identity holds Key Vault Secrets User and nothing wider, and the administration vault is a
  separate resource the app identity has no grant on at all. Container Apps resolves secret references
  over that endpoint, so moving either vault behind a private endpoint is not a one-property change —
  it needs the `privatelink.vaultcore.azure.net` zone, an address out of the range reserved above, a
  VNet link, and a decision about how an operator reaches the vault to store a secret afterwards.
  Revisit when network-level isolation is wanted alongside the identity-level control, and do the
  zone, the address and the operator path in one change rather than three.
- **No NSG on either subnet.** Neither service requires one, and an over-restrictive NSG on an ACA
  subnet is a common way to break the platform's own traffic. Revisit if the security review wants
  one, but design it against the Container Apps required-traffic documentation, not from first
  principles.
- **Job sizing is not benchmarked.** `cpu: 0.5 / memory: 1Gi` mirrors the app container, and both
  `replicaTimeout` values are estimates — 1800s for migrations (long enough for a cold GeneralPurpose
  server, short enough that a migration holding schema locks surfaces rather than hangs) and 600s for
  capabilities. The latter is mostly not the write: it is a wall-clock deadline over image pull, host
  boot and the transaction, and the app's own documented cold-start budget is 155s. Revisit both after
  the first real run, not before.
- **The capabilities job gets no `APPLICATIONINSIGHTS_CONNECTION_STRING`, deliberately.** Its stdout
  already reaches Log Analytics through the environment's `appLogsConfiguration`, which is what
  `az containerapp job logs show` reads, and that is the channel an operator actually uses. Wiring the
  OpenTelemetry exporter into a one-shot process would also be unreliable: the batch exporter flushes
  on an interval, and this process exits as soon as the verb returns, so a short run could lose the
  telemetry it paid startup cost for. The durable record of what changed is `platform_audit_events`,
  not a trace.
- **`deploy-prod` does not re-pin the capabilities job's image.** It could
  (`az containerapp job update --image`, which merges rather than replacing), but that would add an
  unexercised step to the prod deploy path for something the runbook does not depend on — the
  invocation reads the image off the running app. Reconsider once the deploy path has run for real.
- **Do not place a resource lock on the private DNS zone.** Azure documents that locks there break
  Postgres HA failover.
