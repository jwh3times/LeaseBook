import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validate } from "./customer-environments.mjs";

const plan = JSON.parse(
  readFileSync(
    new URL("../infra/customer-environments.json", import.meta.url),
    "utf8",
  ),
);

test("dormant customer topology rejects exposure and lost availability", () => {
  validate(plan);
  for (const [target, changes] of [
    ["prod", { replicas: 1.5 }],
    ["customer-staging", { replicas: -1 }],
    [
      "customer-staging",
      { access: "public", books: "customer", effects: "live" },
    ],
    [
      "prod",
      { replicas: 0, ha: "Disabled", region: "westus", database: "public" },
    ],
    [
      "prod",
      {
        proxy: "*",
        host: "demo.leasebook.io",
        migration: "hosted-runner",
        enabled: true,
      },
    ],
  ]) {
    for (const [key, value] of Object.entries(changes)) {
      const copy = structuredClone(plan);
      copy[target][key] = value;
      assert.throws(() => validate(copy), /prod|customer-staging/, key);
    }
  }
});

test("the release identity can stop the app but never restart a stopped one", () => {
  for (const { grants } of Object.values(plan)) {
    assert.ok(grants.release.includes("deactivate-revisions:app"));
    assert.ok(!grants.release.some((grant) => /^activate/.test(grant)));
  }
});

test("every resource and identity is local and grants are exact", () => {
  for (const target of Object.values(plan)) {
    assert.ok(target.grants.runtime.includes("read-create:statements"));
    assert.notEqual(target.resources.statements, target.resources.documents);
  }
  const wide = structuredClone(plan);
  wide.prod.grants.runtime.push("read-write:statements");
  assert.throws(() => validate(wide), /prod/);
  for (const [name, reference] of Object.entries(plan.prod.resources)) {
    for (const foreign of [
      plan["customer-staging"].resources[name],
      "lb-demo-" + name,
    ]) {
      const copy = structuredClone(plan);
      copy.prod.resources[name] = foreign;
      assert.throws(() => validate(copy), /prod/, reference);
    }
  }
  for (const role of ["runtime", "migrator", "verifier", "release"]) {
    const copy = structuredClone(plan);
    copy.prod.grants[role].push("read:migrationSecret");
    assert.throws(() => validate(copy), /prod/);
  }
});
