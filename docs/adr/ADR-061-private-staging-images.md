# ADR-061: Deploy two private images to staging

- **Status:** Accepted (amended by ADR-062)
- **Date:** 2026-12-16
- **Deciders:** Jerry Holland

## Context

[ADR-060](ADR-060-hosted-demo-deployment.md) separated container review from deployment with
two candidate packages and two public release packages. The hosted environment needs access
to the reviewed bytes. It has no requirement for anonymous distribution. The application and
migration roles have separate entry points and credentials regardless of the data being served.

## Decision

Amend ADR-060's registry and approval model. Build the tested revision into two private GHCR
packages, `leasebook` and `leasebook-migrator`. Require both packages to exist and be private
before uploading. Verify the uploaded manifests and present their immutable digests for review.
Use one protected `demo` environment approval for migration and rollout. The job must succeed
before the app changes. A build without deployment supports first installation.

Both workloads use a dedicated read-only registry account. Store its token in Key Vault and grant
each existing identity read access to that one secret. Keep the database grants separate. Retain
the existing Azure resource names, scale-to-zero configuration, restricted ingress, synthetic
fixtures and payment restrictions.

## Amendment 2026-12-20

Reserve `demo` for manual dispatch from main. Require a new approval per run and a fresh
dispatch after failure. Retire the legacy `staging` trust. Never transfer it to automation.
Reserve `customer-staging` for restricted, synthetic validation after successful main push CI.
It has no manual entry point. Customer staging and production default to disabled.
The [target configuration](../../infra/README.md#release-boundaries) separates federation
and Azure permissions. Enabling customer hosting requires separate operator acceptance.

[ADR-041](ADR-041-durable-keyring-and-proxy-trust.md) still applies. Each deployment needs
its own Postgres keyring, wrapping key and runtime identity. Preserve historical demo key
versions. Verify each ingress peer and hop count independently before trusting forwarded
headers. Check client addresses, host-only sessions and MFA after restart in each target.

## Amendment 2026-12-23

Production promotes the same two private images by digest from GHCR, so it no longer needs its own
registry or a build during deployment. A release is admitted only with a successful main CI run and
a passed staging rehearsal for that exact run and attempt. It must then replace the serving release
on a disposable network. The serving release has to pass its own journeys on the new schema.
Lost rows or a change to an append-only table stop it, and other changes to existing data go to the
approver. Every release needs a new approval on `prod`, urgent and
self-authored ones included, and the job refuses an approval while administrators can bypass the
gate. Success requires non-writing external checks and an in-network invariant sweep as
`leasebook_ops`. Failure stops without reversing the migration.
[Production promotion](../../infra/README.md#production-promotion) holds the procedure and the
infrastructure still to be provided. Production remains disabled.

## Consequences

This removes the publication step and the need for a separate staging registry. Operators must
prepare the packages, rotate the pull token and retain deployed digests for cold starts and
rollback. Both identities can read both images. Credentials must never be built into an image.
Registry checks cannot prevent a concurrent visibility change during upload.

## Revisit trigger

Revisit before the first external image distribution, if the pull account cannot be restricted
to the two packages, or if token rotation or registry availability interrupts a cold start.
