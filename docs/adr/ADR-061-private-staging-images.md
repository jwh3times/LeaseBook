# ADR-061: Deploy two private images to staging

- **Status:** Accepted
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
Use one protected `staging` environment approval for migration and rollout. The job must succeed
before the app changes. A build without deployment supports first installation.

Both workloads use a dedicated read-only registry account. Store its token in Key Vault and grant
each existing identity read access to that one secret. Keep the database grants separate. Retain
the existing Azure resource names, scale-to-zero configuration, restricted ingress, synthetic
fixtures and payment restrictions. The separate dev and prod deployments remain unchanged.

## Consequences

This removes the publication step and the need for a separate staging registry. Operators must
prepare the packages, rotate the pull token and retain deployed digests for cold starts and
rollback. Both identities can read both images. Credentials must never be built into an image.
Registry checks cannot prevent a concurrent visibility change during upload.

## Revisit trigger

Revisit before the first external image distribution, if the pull account cannot be restricted
to the two packages, or if token rotation or registry availability interrupts a cold start.
