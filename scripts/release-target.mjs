import { readFileSync } from "node:fs";

const env = process.env;
const target = process.argv[2];

// Review history belongs to the run, so never reuse it on a later attempt.
function approved(reviews, name) {
  return (
    Array.isArray(reviews) &&
    reviews.length === 1 &&
    reviews[0].state === "approved" &&
    reviews[0].environments.some((environment) => environment.name === name)
  );
}

// An approval means nothing if the gate that asked for it can be skipped.
function guarded(environment) {
  const rules = environment?.protection_rules ?? [];
  return (
    environment?.name === "prod" &&
    environment.can_admins_bypass === false &&
    rules.some(
      (rule) =>
        rule.type === "required_reviewers" && rule.reviewers?.length > 0,
    ) &&
    rules.some((rule) => rule.type === "branch_policy")
  );
}

function authorized() {
  if (
    env.GITHUB_REPOSITORY !== "jwh3times/LeaseBook" ||
    env.GITHUB_REF !== "refs/heads/main" ||
    !env.RELEASE_CLIENT_ID
  )
    return false;

  // Admission only. There is no customer deployment job or demo fallback.
  if (target === "customer-staging") {
    return (
      env.GITHUB_EVENT_NAME === "push" &&
      env.CUSTOMER_STAGING_DEPLOYMENT_ENABLED === "true" &&
      env.RELEASE_CLIENT_ID === env.STAGING_RELEASE_CLIENT_ID &&
      env.DEMO_RELEASE_CLIENT_ID &&
      env.RELEASE_CLIENT_ID.toLowerCase() !==
        env.DEMO_RELEASE_CLIENT_ID.toLowerCase()
    );
  }

  if (
    env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
    env.GITHUB_RUN_ATTEMPT !== "1"
  )
    return false;

  // Self-approval is allowed for the sole maintainer. Skipping approval is not,
  // whoever dispatched the run and however urgent it is.
  if (target === "prod") {
    if (
      env.PROD_DEPLOYMENT_ENABLED !== "true" ||
      env.RELEASE_CLIENT_ID !== env.PROD_RELEASE_CLIENT_ID ||
      !env.DEMO_RELEASE_CLIENT_ID ||
      env.RELEASE_CLIENT_ID.toLowerCase() ===
        env.DEMO_RELEASE_CLIENT_ID.toLowerCase()
    )
      return false;
    const { reviews, environment } = JSON.parse(readFileSync(0, "utf8"));
    return approved(reviews, "prod") && guarded(environment);
  }

  if (
    target !== "demo" ||
    env.DEMO_DEPLOYMENT_ENABLED !== "true" ||
    env.RELEASE_CLIENT_ID !== env.DEMO_RELEASE_CLIENT_ID
  )
    return false;
  return approved(JSON.parse(readFileSync(0, "utf8")), "demo");
}

if (!authorized()) {
  console.error("::error::Release target, identity or approval did not match.");
  process.exitCode = 1;
}
