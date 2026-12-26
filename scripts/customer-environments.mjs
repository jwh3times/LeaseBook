import assert from "node:assert/strict";

// Validate desired state only. No credentials, Azure calls or activation switch.
export function validate(plan) {
  assert.deepEqual(Object.keys(plan).sort(), ["customer-staging", "prod"]);
  for (const [target, definition] of Object.entries(plan)) {
    const prod = target === "prod";
    const required = {
      enabled: false,
      region: "eastus2",
      platform: "Container Apps",
      host: prod ? "app.leasebook.io" : "staging.leasebook.io",
      proxy: "verified-single-hop",
      tls: true,
      cookies: "secure-host-only",
      access: prod ? "invitation-only" : "identity-restricted",
      signup: false,
      books: prod ? "empty" : "synthetic",
      effects: prod ? "disabled" : "sandbox",
      database: "VNet-injected PostgreSQL 18",
      ha: prod ? "ZoneRedundant" : "Disabled",
      migration: "in-network job",
      caMount: "read-only on both workloads",
      approval: prod
        ? "after staging acceptance, per release"
        : "initial activation then successful main CI",
    };
    const { replicas, resources, grants, ...settings } = definition;
    // Logical references, including the principals. Forbid aliases, inherited
    // scopes and extra grants even when the two customer plans agree.
    const names = [
      "group",
      "network",
      "database",
      "vault",
      "runtimeSecret",
      "migrationSecret",
      "wrappingKey",
      "keyring",
      "documents",
      "statements",
      "sessions",
      "queue",
      "telemetry",
      "mail",
      "integrations",
      "app",
      "job",
      "runtime",
      "migrator",
      "release",
      "opsSecret",
      "verification",
      "verifier",
    ];
    assert.deepEqual(
      resources,
      Object.fromEntries(names.map((name) => [name, `lb-${target}-${name}`])),
      target,
    );
    assert.deepEqual(
      grants,
      {
        runtime: [
          "read:runtimeSecret",
          "read-write:keyring",
          "wrap-unwrap:wrappingKey",
          "read-write:documents",
          "read-create:statements",
          "read-write:sessions",
          "process:queue",
          "append:telemetry",
          "send:mail",
          "use:integrations",
        ],
        migrator: ["read:migrationSecret"],
        verifier: ["read:opsSecret"],
        release: [
          "read-update:app",
          "read-revisions:app",
          "deactivate-revisions:app",
          "read-start:job",
          "read-executions:job",
          "read-start:verification",
          "read-executions:verification",
        ],
      },
      target,
    );
    assert(
      Number.isSafeInteger(replicas) && replicas >= (prod ? 1 : 0),
      target,
    );
    assert.deepEqual(settings, required, target);
  }
}
