# Test proof

- **Audience:** Coding agents and maintainers configuring engineering skills
- **Status:** Living configuration
- **Owner:** Maintainers
- **Last reviewed:** 2027-01-02

How `test-prover` runs one test on its own here, and how it tells a run that tested nothing from a
pass.

## Test commands

- repo root: `infra/db/supabase.test.mjs` runs with `node --test infra/db/supabase.test.mjs`.
  Use Node's test count. The scratch worktree needs Docker, OpenSSL on PATH (Git Bash on Windows),
  and the .NET SDK. Run `dotnet tool restore` and `dotnet restore src/LeaseBook.Web` in the scratch
  worktree first. The replay builds the host and uses a disposable database.
- repo root: the .NET suites, `tests/LeaseBook.Tests.*/**/*Tests.cs` (xUnit v3 on Microsoft
  Testing Platform), one test project per folder under `tests/`.
  - One file (a file holds one class):
    `f=<file>; dotnet test --project "$(echo "$f" | cut -d/ -f1-2)" --filter-class "*.$(basename "$f" .cs)"`;
    one test by name: the same with
    `--filter-method "*.$(basename "$f" .cs).<name>"`. A theory counts each of its cases.
  - The count is MTP's `Test run summary:` block, which `mutate.mjs` reads already.
  - The scratch worktree needs nothing: `dotnet test` restores and builds the project on its own.
  - Not provable without a running Docker engine: the projects that use Testcontainers
    (`Accounting`, `Capabilities`, `Integration`, `Operations`, `Payments`, `Tenancy`). Their tests
    fail at fixture start without one.
  - `dotnet test` can end `Zero tests ran` (exit 5) on a project whose tests pass
    (`local-runs.md`). That run is not proof either way; the built host
    `tests/<Project>/bin/Debug/net10.0/<Project>.exe -class <FQN>` runs the class instead.
- `web/`: Vitest, `src/**/*.{test,spec}.{ts,tsx}`.
  - One file: `npx vitest run <file>`; one test by name: `npx vitest run <file> -t "<name>"`.
  - **A `-t` pattern that matches nothing reports every test skipped** (`Tests  N skipped (N)`),
    not a failure. `-t` is a regular expression over the test's full name, which Vitest 5 joins
    with a spaced `>`: `-t "<describe> > <test>"`. The describe and test names joined by a plain
    space match nothing, and so does an unescaped `(`: the describe `Edit a property (#783)` needs
    `-t "Edit a property \(#783\) > closes on Cancel without saving"`. A bare test name works, but
    it runs every test of that name, and names repeat across describe blocks (two in
    `PropertyDetailPage.test.tsx` each have a "shows the server’s refusal with its support
    reference…" test).
  - The count is Vitest's `Tests  N passed (N)` line, which `mutate.mjs` reads already.
  - The scratch worktree links `web/node_modules`.
- repo root: `scripts/*.test.mjs`, node's built-in test runner.
  - One file: `node --test <file>`; one test by name:
    `node --test --test-name-pattern="<name>" <file>`, with `<name>` regex-escaped.
  - The count is node's `ℹ tests N` line, which `mutate.mjs` reads already.
  - The scratch worktree needs nothing: the root `package.json` has no dependencies.
- `web/`: the website's Worker and preflight suites, `site/*.test.mjs`, on the same runner, command
  and count as `scripts/*.test.mjs`. Run them from `web/`, which their fixture paths assume.
  - The scratch worktree links `web/node_modules`. `cutover.test.mjs` and `preflight.test.mjs` also
    need `npm run site:build` run there first, because `site/dist/` is ignored by Git.
- `web/`: the website's browser suite, `site/preview.spec.ts` (Playwright with Chromium installed).
  - One file: `npx playwright test --config site/playwright.config.ts`; one test by name: the same
    with `-g "<name>"`, regex-escaped. The count is Playwright's `Running N tests` line, which
    `mutate.mjs` reads already.
  - It links `web/node_modules` and needs `npm run site:build` first. Build again after changing or
    reverting a page source, since the preview serves `site/dist/`.
  - ports: 4373
- `web/e2e/`: Playwright, `*.spec.ts`. Not provable here: it needs Postgres and a seeded host
  (`npm run e2e:fresh`, `docs/runbooks/local-dev.md`).
