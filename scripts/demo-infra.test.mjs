import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function compile(file = "infra/demo.bicep") {
  const compiler =
    process.platform === "win32"
      ? join(homedir(), ".azure", "bin", "bicep.exe")
      : "az";
  const args = compiler === "az" ? ["bicep", "build", "--file"] : ["build"];
  const { resources, parameters, variables } = JSON.parse(
    execFileSync(compiler, [...args, file, "--stdout"]),
  );
  return { resources: Object.values(resources), parameters, variables };
}

test("restricted demo matches the release ingress and scaling gate", () => {
  const { resources, parameters } = compile();
  const { properties: app, condition } = resources.find(
    (r) => r.type === "Microsoft.App/containerApps",
  );
  assert.equal(parameters.runtimeDigest.nullable, true);
  assert.equal(parameters.runtimeDigest.defaultValue, undefined);
  assert.equal(condition, "[not(equals(parameters('runtimeDigest'), null()))]");
  assert.equal(app.configuration.activeRevisionsMode, "Single");
  assert.equal(app.configuration.ingress.external, false);
  assert.equal(app.configuration.ingress.allowInsecure, false);
  assert.equal(app.configuration.ingress.targetPort, 8080);
  assert.equal(app.template.scale.minReplicas, 0);
  assert.ok(app.template.scale.rules.some((rule) => rule.http));
  assert.equal(app.workloadProfileName, "Consumption");
});

test("manual migration matches the workflow override and keeps credentials separate", () => {
  const { resources, variables } = compile();
  const job = resources.find((r) => r.type === "Microsoft.App/jobs");
  const app = resources.find((r) => r.type === "Microsoft.App/containerApps");
  const config = job.properties.configuration;
  assert.equal(config.triggerType, "Manual");
  assert.deepEqual(config.manualTriggerConfig, {
    parallelism: 1,
    replicaCompletionCount: 1,
  });
  assert.equal(config.replicaRetryLimit, 0);
  assert.ok(config.replicaTimeout > 0 && config.replicaTimeout <= 1800);
  assert.equal(job.properties.template.containers[0].name, "migrate");
  const identities = [];
  for (const [target, key] of [
    [job, "Migrations"],
    [app, "Default"],
  ]) {
    const [container] = target.properties.template.containers;
    const secret = "connectionstrings-" + key.toLowerCase();
    const refs = target.properties.configuration.secrets;
    assert.deepEqual(
      refs.map((s) => s.name),
      [secret, "ghcr-pull"],
    );
    assert.ok(refs[0].keyVaultUrl.includes("secrets/" + secret));
    assert.equal(refs[1].identity, refs[0].identity);
    assert.ok(refs[1].keyVaultUrl.includes("secrets/ghcr-pull"));
    assert.equal(
      target.properties.configuration.registries,
      "[variables('registries')]",
    );
    assert.deepEqual(variables.registries, [
      {
        server: "ghcr.io",
        username: "[parameters('registryUsername')]",
        passwordSecretRef: "ghcr-pull",
      },
    ]);
    const image = key === "Default" ? "leasebook" : "leasebook-migrator";
    assert.ok(
      container.image.includes("ghcr.io/jwh3times/" + image + "@sha256:"),
    );
    assert.ok(!container.env.some((e) => e.secretRef === "ghcr-pull"));
    const assigned = Object.keys(target.identity.userAssignedIdentities);
    assert.equal(assigned.length, 1);
    assert.ok(assigned[0].includes(refs[0].identity.slice(1, -1)));
    identities.push(refs[0].identity);
    assert.deepEqual(
      container.env.filter((e) => e.name.startsWith("ConnectionStrings__")),
      [{ name: "ConnectionStrings__" + key, secretRef: secret }],
    );
  }
  assert.notEqual(...identities);
  assert.ok(
    job.properties.template.containers[0].env.some(
      (e) =>
        e.name === "LEASEBOOK_REQUIRE_VERIFIED_POSTGRES_TLS" &&
        e.value === "true",
    ),
  );
});

test("both workload identities get only secret-scoped registry reads", () => {
  const { resources, variables } = compile("infra/staging-registry.bicep");
  assert.equal(resources.length, 1);
  const [grant] = resources;
  assert.equal(grant.type, "Microsoft.Authorization/roleAssignments");
  assert.equal(variables.prefix, "lb-demo");
  assert.deepEqual(variables.roles, ["runtime", "migrator"]);
  assert.ok(grant.copy.count.includes("length(variables('roles'))"));
  assert.match(
    grant.properties.principalId,
    /userAssignedIdentities.*variables\('roles'\)\[.*copyIndex\(\)/,
  );
  assert.match(grant.scope, /Microsoft.KeyVault\/vaults\/secrets.*'ghcr-pull'/);
  assert.equal(variables.secretsUser, "4633458b-17de-408a-b874-0445c86b69e6");
  assert.ok(
    grant.properties.roleDefinitionId.includes("variables('secretsUser')"),
  );
});

test("demo grants only runtime read and create on statements", () => {
  const { resources } = compile("infra/demo-foundation.bicep");
  const role = resources.find(
    (r) => r.type === "Microsoft.Authorization/roleDefinitions",
  );
  const blobs =
    "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/";
  assert.deepEqual(role.properties.permissions, [
    { actions: [], dataActions: [blobs + "read", blobs + "add/action"] },
  ]);
  const grants = resources.filter(
    (r) =>
      r.type === "Microsoft.Authorization/roleAssignments" &&
      r.scope?.includes("Microsoft.Storage"),
  );
  assert.equal(grants.length, 1);
  assert.ok(grants[0].scope.includes("/default/statements'"));
  assert.equal(
    grants[0].properties.principalId,
    "[reference('runtime').principalId]",
  );
  assert.ok(
    grants[0].properties.roleDefinitionId.includes(role.name.slice(1, -1)),
  );
  const workloads = compile().resources;
  for (const type of ["containerApps", "jobs"]) {
    const target = workloads.find((r) => r.type === "Microsoft.App/" + type);
    const { env } = target.properties.template.containers[0];
    const account = env.find(
      (e) => e.name === "Reporting__ArtifactStorageAccount",
    );
    if (type === "jobs") assert.equal(account, undefined);
    else {
      assert.equal(
        env.find((e) => e.name === "AZURE_CLIENT_ID")?.value,
        "[reference('runtime').clientId]",
      );
      assert.equal(
        env.find((e) => e.name === "Reporting__RequireBlobStorage")?.value,
        "true",
      );
      assert.ok(
        account.value.includes("storageName('demo', resourceGroup().id)"),
      );
      assert.ok(grants[0].scope.includes(account.value.slice(1, -1)));
    }
  }
});

test("foundation limits each workload to its own database secret", () => {
  const { resources, parameters, variables } = compile(
    "infra/demo-foundation.bicep",
  );
  assert.equal(parameters.grantDatabaseAccess.defaultValue, false);
  const grants = resources.filter(
    (r) => r.type === "Microsoft.Authorization/roleAssignments",
  );
  const readers = grants.filter((g) => {
    const role = g.properties.roleDefinitionId.replace(
      /variables\('([^']+)'\)/g,
      (_, name) => variables[name],
    );
    return role.includes("4633458b-17de-408a-b874-0445c86b69e6");
  });
  assert.equal(readers.length, 2);
  for (const [identity, secret] of [
    ["runtime", "default"],
    ["migrator", "migrations"],
  ]) {
    const grant = readers.find((g) =>
      g.scope?.includes("connectionstrings-" + secret),
    );
    assert.ok(grant?.properties.principalId.includes(identity));
    assert.equal(grant.condition, "[parameters('grantDatabaseAccess')]");
  }
});
