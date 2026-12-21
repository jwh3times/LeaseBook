# ADR-060: Host the seeded demo on a scale-to-zero app

- **Status:** Accepted (amended by ADR-061)
- **Date:** 2026-12-15
- **Deciders:** Jerry Holland

## Context

[ADR-061](ADR-061-private-staging-images.md) replaces the registry and approval model below.

## Amendment 2026-12-20

The persistent staff demo retains its existing books, jobs, keys and artifacts. Only a manual
release from main with explicit approval for the reviewed pair may update it. The historical
name `staging` refers to that demo. Restricted customer staging is a separate, initially disabled
target for successful main pushes. It must never migrate, seed or update the demo.

## Original decision context

LeaseBook needs a signed-in, hosted demo that can sit idle between visits. The existing Azure
Container Registry and PostgreSQL Flexible Server deployment path covers the infrastructure in
[ADR-027](ADR-027-prod-private-networking-and-migration-job.md). A seeded demo can trade a cold start
and continuous background work for lower idle cost.

## Decision

- Use Azure Container Apps Consumption in East US 2 with HTTP scaling and zero minimum replicas.
  Serve the app through its secured web host. Keep runtime identity, Data Protection keys and
  durable artifacts in the reviewed Azure Key Vault and storage configuration.
- Use a dedicated Supabase PostgreSQL database with the provider's Micro compute on Pro. Plan for
  PostgreSQL 17 and verify the hosted version, extensions and database roles before use. PostgreSQL
  18 remains the repository default. Use the session pooler where the connection route requires
  IPv4. Keep the Supabase Data API disabled.
- Keep separate database roles for runtime, migrations and operations. Use verified TLS for runtime
  and migration connections. Preserve forced row-level security, transaction-local organization and
  persona context, and append-only journal grants.
- Build the runtime and migrator from the exact successful main-branch CI commit. Stage them in
  private GitHub Container Registry packages for review. Promote the reviewed digests to the public
  demo packages with matching source references. Verify that Azure can pull those digests without a
  registry credential.
- Separate package publication and restricted deployment approvals. Use GitHub Actions OIDC scoped
  to the demo resources. Start a standalone Container Apps migration job using its own credential,
  which it resolves from Key Vault. Promote the app only after that exact execution succeeds.
- Check the seeded trust invariants before publication and after reseeding. Perform hosted role and
  isolation checks and verify sign-in after reaching zero replicas. Use a separately approved ingress
  change for public access.

## Consequences

The first request after idle includes a cold start. Embedded background work runs while the app is
active. The demo uses synthetic records and excludes live payments. The production database topology
and its operator acceptance remain under ADR-027.

The release workflow can build, publish and promote reviewed images into an existing restricted
demo target. Infrastructure provisioning, role bootstrap, secure fixture seeding and ingress
publication require their own reviewed procedures and operator approval.
