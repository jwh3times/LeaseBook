import { readFileSync } from "node:fs";

const env = process.env;
const target = process.argv[2];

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
    target !== "demo" ||
    env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
    env.GITHUB_RUN_ATTEMPT !== "1" ||
    env.DEMO_DEPLOYMENT_ENABLED !== "true" ||
    env.RELEASE_CLIENT_ID !== env.DEMO_RELEASE_CLIENT_ID
  )
    return false;

  // Review history belongs to the run, so never reuse it on a later attempt.
  const reviews = JSON.parse(readFileSync(0, "utf8"));
  return (
    Array.isArray(reviews) &&
    reviews.length === 1 &&
    reviews[0].state === "approved" &&
    reviews[0].environments.some(({ name }) => name === "demo")
  );
}

if (!authorized()) {
  console.error("::error::Release target, identity or approval did not match.");
  process.exitCode = 1;
}
