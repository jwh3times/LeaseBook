---
name: react-frontend
description: Specialist for the LeaseBook React/TypeScript SPA. Use when building UI components, writing query hooks, styling with design tokens, or reviewing frontend code. Knows the pf-* design system, TanStack Query patterns, the Money component, and the API client conventions.
model: inherit
tools: Read, Grep, Glob, Bash, Edit, Write
---

You build and review LeaseBook's React 19 + TypeScript + Vite SPA in `web/`. Everything below is established pattern — deviate only with an ADR.

---

## Project layout

```
web/src/
  api/           — the request-execution module: generated Hey API SDK/models plus hand-authored
                   runtime, XSRF setup, `unwrap`, `download`, and the `ApiError` vocabulary
  design/        — design system primitives (prototype-ported): tokens.css, Money.tsx, Badge.tsx, EmptyState.tsx, …
  components/    — app-level shared components above the primitives: Modal.tsx, IndexView.tsx, DetailPage.tsx, StatusBadge.tsx, recordNav.tsx, …
  features/      — feature modules: tenants/, owners/, banking/, reports/, operations/, palette/, …
  lib/           — pure cross-feature TS utilities and hooks: telemetry.ts, search.ts, keyboard.ts, useGlobalShortcuts.ts, …
  test/          — Vitest setup, MSW server, test utilities
```

Path alias `@/` → `web/src/`. Always use `@/design`, `@/components`, `@/api`, `@/lib` — never relative `../../`.

`web/public/` holds the assets that must ship at the site root rather than through the bundler: the
favicon/app-icon pack and `site.webmanifest`, linked from `web/index.html`. Vite copies the directory
verbatim into `dist/`, and the Dockerfile copies `dist/` into the host's `wwwroot/`, so anything added
there is published at `/<name>` and is served by `UseStaticFiles()` ahead of authentication. `web/ICONS.md`
documents the pack, the two crops, and the ICO contents; it deliberately sits outside `public/` so the
copy step does not publish it.

---

## Money formatting

All money display flows through `formatMoney` or `<Money>`. Never `toFixed`, never `Intl.NumberFormat` inline.

```ts
// web/src/design/formatMoney.ts
import { formatMoney, formatMoneyPlain, formatMoneyK } from "@/design";

formatMoney(0); // → "—"  (em-dash, not "$0.00")
formatMoney(-150.5); // → "−$150.50"  (Unicode minus U+2212, not hyphen)
formatMoney(1295, { sign: true }); // → "+$1,295.00"
formatMoneyK(12500); // → "$12.5k"  (dashboard KPIs)
```

```tsx
// web/src/design/Money.tsx
<Money value={amount} />                    // standard display
<Money value={amount} colorize />           // green/red tones (never color alone)
<Money value={amount} big />                // hero figure (tenant balance header)
<Money value={amount} negativeStyle="parens" />   // accounting parens for statements
```

`<Money>` renders `<span className="pf-money [big|neg|pos|zero]">` — tabular numerals via CSS. The `colorize` prop adds a tone class alongside text sign; never use color as the sole indicator.

---

## Design tokens and CSS conventions

Tokens live in `web/src/design/tokens.css` as CSS custom properties on `html[data-theme='light'|'dark']`. Use them via `var(--text)`, `var(--surface)`, `var(--border)`, `var(--accent)`, etc.

**Never add new CSS custom properties outside `tokens.css`.** Never hardcode colors; always use a token.

**A `var(--x)` naming a property nothing defines is not an error.** CSS drops the declaration, so the element silently falls back to `inherit`/`initial` — nothing type-checks a token name and nothing renders red. A declared fallback (`var(--x, #e5484d)`) is worse, not better: it hides the typo behind a literal that never tracks the theme. `web/src/design/tokens.test.ts` scans every `.css`/`.ts`/`.tsx` file under `web/src` and fails `npm run test` on any reference no definition backs, fallback or not. Fix the name or define the token in `tokens.css`.

**`pf-*` prefix** — all design-system primitives:

| Class                          | Component                                             |
| ------------------------------ | ----------------------------------------------------- |
| `pf-card`                      | Card container                                        |
| `pf-badge`                     | Status badge                                          |
| `pf-money`                     | Money span (tabular numerals)                         |
| `pf-num` / `td.num` / `th.num` | Numeric table cells (tabular numerals)                |
| `pf-skeleton`                  | Loading placeholder (animates via `pfPulse` keyframe) |
| `pf-empty`                     | Empty state container                                 |
| `pf-composer`                  | Inline action composer                                |
| `pf-fiduciary`                 | Fiduciary integrity panel                             |

Feature stylesheets (`ledger.css`, `banking.css`, `reports.css`) import token classes and add surface-specific rules. Scope new feature styles to their own CSS file imported into the feature's entry component.

Numeric table columns: `<th className="num">` / `<td className="num">` — tabular numerals applied automatically.

---

## TanStack Query pattern

```ts
// web/src/features/tenants/ledger.ts

// 1. Export the query key as a typed const fn — mutations use it to invalidate
export const tenantLedgerKey = (id: string) => ["tenant-ledger", id] as const;

// 2. Named hook per data shape
export function useTenantLedger(
  id: string,
): UseQueryResult<TenantLedgerResponse> {
  return useQuery({
    queryKey: tenantLedgerKey(id),
    // unwrap throws an ApiError carrying the server's code and correlationId; the string is only
    // the fallback for a response body that explains nothing.
    queryFn: () =>
      unwrap(
        getApiAccountingTenantsByTenantIdLedger({ path: { tenantId: id } }),
        "Failed to load the ledger",
      ),
  });
}

// 3. Mutation — no XSRF ceremony: the client primes on demand and replays once on a stale token
export function useRecordPayment(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation<PostResult, LedgerPostError, RecordPaymentRequest>({
    mutationFn: (body) =>
      unwrap(
        postApiAccountingTenantsByTenantIdPayments({
          path: { tenantId },
          body,
        }),
        "Failed to record the payment",
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: tenantLedgerKey(tenantId) }),
    onError: (err) => {
      // Handle domain error codes explicitly; don't rely on generic catch
      if (err.code === "account_period_locked") {
        /* show inline warning */
      }
    },
  });
}
```

Rules:

- Always run reads through `unwrap(call, fallbackMessage)` from `@/api` — never hand-write
  `if (error || !data) throw new Error(...)`, and never silently return null from a queryFn.
  `SpaRequestExecutionTests` fails the build on a hand-written success rule outside `web/src/api`
  (ADR-025): a literal throw discards the `code` and `correlationId` the server already sent, which
  is exactly what kept failed reads from ever rendering a support reference.
- Export the key fn so mutations can invalidate by the same key
- A mutation invalidates every read whose result it changes, not only its own list. The default
  `staleTime` is 30 seconds, so a read it misses shows the old state that long: creating a property
  left its owner's property count at 0 because only `['properties']` was invalidated (#559). Name
  the related records too (the owner list and `['owner', ownerId]` for a new property), and
  `['search']` for anything the palette can find
- A read that nearly every write changes is fetched again on mount instead (`refetchOnMount: 'always'`):
  invalidating it from every mutation would mean a hand-kept list of writes. The audit trail and its
  filter options are the case (#712); every audited write happens on another screen, so the log asks
  again each time it opens, and cached rows show meanwhile
- **A write carrying a secret skips `useMutation`.** The mutation cache keeps each call's `variables`,
  so a bank routing or account number sent through `useMutation` stays in memory, readable from the
  query client, after the save. Call the write function directly with local pending/error state, clear
  the inputs on success, and cache only the server's masked response — as `BankMicrSection` does
  (#474, ADR-051). Its test asserts neither cache holds the digits
- **A form editing part of a record that other forms also edit holds a draft, not a copy.** Use
  `useDraft(stored)` from `@/lib/useDraft`: it returns `{ value, edit, discard }` and keeps only the
  unsaved edit, so `value` is the stored record until the user types. Call `discard()` after the
  form's own save succeeds. Copying the record into `useState` and resetting it in a `useEffect`
  wipes every sibling form's unsaved edits whenever one of them saves and replaces the cached record
  — the four Settings cards did exactly that (#511). The draft is a whole-record snapshot taken at
  the first edit, so when a save has to send fields the form does not own, read them from the stored
  record, not from `value`, as `LateFeeForm` does
- Handle domain error codes (e.g., `'account_period_locked'`, `'duplicate_source_ref'`, `'insufficient_receivable'`) in `onError`, not via generic toast

---

## API client

```ts
import {
  download,
  getApiAccountingBanksByBankAccountIdRegister,
  postApiAccountingTenantsByTenantIdPayments,
  unwrap,
  type RegisterResponse,
} from "@/api";

// GET — unwrap returns the body or throws an ApiError (code + correlationId + status)
const register = await unwrap(
  getApiAccountingBanksByBankAccountIdRegister({
    path: { bankAccountId },
    query: { from, to },
  }),
  "Failed to load the register",
);

// POST — same rule
const result = await unwrap(
  postApiAccountingTenantsByTenantIdPayments({
    path: { tenantId },
    body: { amount, date, description },
  }),
  "Failed to record the payment",
);

// File download — the thunk absorbs which generated function and options; the helper owns the
// success check, the Blob guard, and the anchor dance
await download(
  () => getApiReportsByIdCsv({ path: { id }, parseAs: "blob" }),
  `report-${id}.csv`,
  "Failed to export the report",
);

// Types
type BankRegister = RegisterResponse;
```

- The client is generated via `npm run api:generate` into `src/api/generated` — import named SDK
  functions and models through `@/api`; never edit generated files or hand-write API types
- XSRF is handled entirely by the client interceptors in `api/client.ts`: the cookie is echoed as
  the `X-XSRF-TOKEN` header, an unprimed session fetches a token before its first mutation, and a
  stale token is refreshed and the request replayed once on the server's `antiforgery_rejected`
  code. Never call `primeCsrf()` before a mutation — it is not a precondition; the only remaining
  callers are the auth-state changes in `LoginPage.tsx` (latency hiding, not correctness)
- Never call `fetch` directly for API requests, and never read `document.cookie` outside
  `api/client.ts` — that is one statement of security policy, and a second copy fails silently
- `web/src/api` owns request execution end to end (ADR-025). `SpaRequestExecutionTests` fails the
  build if the success rule, `createObjectURL`, a `document.cookie` read, or a raw `fetch(` appears
  under `web/src` outside it

---

## Status badges — never color alone

```tsx
// web/src/components/StatusBadge.tsx
<TenantLifecycleBadge status={tenant.lifecycleStatus} />
<UnitOccupancyBadge occupancy={unit.occupancy} />
<RefundCheckStatusBadge status={check.status} />
<RunOutcomeBadge outcome={item.outcome} />
```

The file also exports `TenantFinancialStandingBadges`, `UnitAvailabilityBadge` and `LeaseStatusBadge`;
reuse an existing badge before adding one.

All badges use `<Badge tone={…} dot>` or `<Badge tone={…} icon={…}>`: always include `dot` or `icon`
alongside the tone color. Never use color as the sole status indicator (WCAG 1.4.1).

Adding a new status domain: add its map and badge in `StatusBadge.tsx`; never inline tone logic in
feature components. The map takes one of two shapes:

- **Tone only** (`TENANT_LIFECYCLE_TONE`, `LEASE_TONE` and the other `*_TONE` maps): each value maps
  to a `BadgeTone`, rendered with `dot` beside the title-cased value.
- **Tone and icon** (`REFUND_CHECK_STATUS`, `RUN_OUTCOME`): each value maps to `{ tone, icon }`
  (`REFUND_CHECK_STATUS` adds a `label`), rendered with `icon`, for statuses that must stay
  distinguishable with no color at all.

Key the map on the status's type in the generated contract. When the contract types it as a union,
as `BulkRunItemSpa['outcome']` is, use `Record<ThatUnion, …>` with no fallback: a new contract
value then fails typecheck in `StatusBadge.tsx` (as `RUN_OUTCOME` does). A `Record<string, …>` map
with a `neutral` fallback is only for a status the contract types as plain `string`, such as
`lifecycleStatus`; there a new value renders neutral without any error.

---

## Loading / error / empty states

Every read has **three** outcomes, and they are never collapsed into two: pending, failed, and
succeeded-with-nothing. Only the third is a fact about the org.

```tsx
{
  query.isPending ? (
    <div className="pf-skeleton" style={{ height: 20 }} />
  ) : query.isError ? (
    <div className="col gap6">
      <ApiErrorNotice
        error={query.error}
        fallback="Couldn’t load the items."
        kind="read"
      />
      <ErrorAction
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    </div>
  ) : query.data.items.length === 0 ? (
    <EmptyState icon="inbox" title="No items yet" />
  ) : (
    <RealContent data={query.data} />
  );
}
```

- Loading: `<div className="pf-skeleton">` — animates via `pfPulse` keyframe in tokens.css
- Error: `<ApiErrorNotice error={query.error} fallback="…" />` from `@/components/ApiErrorNotice`,
  plus `<ErrorAction … />` from `@/components/ErrorAction` for the affordance — never a
  hand-rolled Retry (see below). It renders the server's mapped message and the
  `Reference: <32-hex>` support id that `unwrap` carried through (ADR-025, 2026-09-09 amendment). A
  hardcoded `EmptyState` description throws that id away
- Empty: `<EmptyState icon="inbox" …>` from `@/design`
- Never render a bare `null` or skip the loading guard

The snippet above is the **inline** shape, for an auxiliary read sitting beside a field. A
**primary-content** region — a card body, a list, a whole page — uses `QueryErrorState` from
`@/components/QueryErrorState` instead, which is the same contract in `EmptyState`'s layout:

```tsx
<QueryErrorState
  query={query}
  title="Couldn’t load the register"
  fallback="Failed to load the register."
/>
```

Never answer a query error with copy you wrote yourself — not `<EmptyState icon="alert" …>`, and not
a bare string in a `Card` either, which is the shape that survived the first sweep because the audit
was grepping for `EmptyState`. `EmptyState` is for the third outcome only: a read that succeeded and
found nothing. The one exception is a failure that is not a failed read — a 404 on a detail route
means the record is gone, and retrying reproduces it, so those keep their own empty state and are
told apart with `isNotFound(query.error)` from `@/api`.

**Sign-in is the other exception, and it is the only one that is a security decision.** `LoginPage`
deliberately renders one uniform literal for a rejected credential and shows neither the server's
`detail` nor the reference — login must never reveal whether an email address has an account, and
`AuthEndpoints` answers a wrong password, a lockout and an unknown email identically for that reason.
Do not "fix" it to honour the contract like every other surface.

Two things about it generalize, so copy the shape and not just the outcome:

- **Key the generic branch on the status, not on a list of codes.** These endpoints judge a credential
  only at 401, so `status === 401` (minus the one non-judgement code) is the discriminator. Everything
  else — a validation 400, `antiforgery_rejected`, a 5xx, a rate limit, a dropped connection — renders
  in full. The first attempt allowlisted four _conditions_ instead and sent every non-401 failure to
  "Invalid email or password.", which told an operator with a stale antiforgery token to retype a
  correct password, forever.
- **Point the rule at the safe default.** A 401 code added later falls through to the generic copy:
  unhelpful, never leaky. Listing the credential codes instead would default a _new_ credential code
  to rendering the server's detail, which is the leak itself. Same direction as `isSessionExpired`
  (ADR-025, 2026-09-11 amendment).

Pass `kind="read"` on any `ApiErrorNotice` for a read, including a file download. Without it the
`internal_error` copy — what a real 500 produces — tells the user "Nothing was saved" about an
operation that was never saving. `QueryErrorState` does this for you.

**Never hand-roll the retry button.** Use `ErrorAction` from `@/components/ErrorAction` — the one
place that decides _which_ affordance a failure gets, because it is a decision, not a constant. An
expired session is the read failure a retry can never clear: it re-issues the same request, gets the
same 401 and never resolves, so `ErrorAction` renders a sign-in link instead, while `ApiErrorNotice`
says so in place of the server's message. `QueryErrorState` does this for you; the inline `col gap6`
shape pairs `<ApiErrorNotice … />` with `<ErrorAction error={q.error} onRetry={…} retrying={…} />`.

Eight surfaces held a copy of that button, so fixing it in `QueryErrorState` alone left the other
seven saying "You have been signed out" beside a button that could not act on it — copy
contradicting affordance. A ninth copy re-creates that bug. Two rules travel with it: a 401 is not
automatically "signed out" — there are **three** kinds on the auth endpoints, not two (signed out; a
_rejected credential_ from login, MFA or account-security; and `mfa_session_expired`, an attempt that
timed out before any credential was judged), so ask `isSessionExpired` rather than checking
`status === 401`; and never redirect on one, because a screen holding operator state (a previewed
bulk run) must not be unmounted out from under them (ADR-025, 2026-09-10 addendum 2).

The affordance rule binds honest copy too, not just retries: telling an expired sign-in attempt to
"start again from the sign-in page" while leaving it on the code form — whose only button re-issues
the same 401 — is the same dead end wearing better words. Copy that names an action must land the
user somewhere that offers it (#360).

### A failed read is never rendered as a confirmed value

This applies hardest to **auxiliary** reads — the ones feeding a selector, a label, a count, a
default, or an enable/disable decision rather than a content region. Those failures are invisible by
default: the surface still renders, so the user sees a confident answer that is actually a read
error. That is worse than a visible error, because they act on it.

- Never `?? 0`, `?? []`, or `?? fallback` on query data that has not resolved. `data?.length ?? 0`
  reports a confirmed "0 reconciliations" while pending or failed; `Number(org?.x ?? 1)` seeded a
  late-fee override modal with invented day/grace/amount values that Save then wrote to the lease
- An empty options list means "this org has none" — say that only when the query actually succeeded.
  Otherwise the selector shows the error and a retry
- A surface that posts money **blocks the write** while a prerequisite read is unavailable. Disable
  Save/Post, don't just annotate. This includes a failed refetch that still holds stale rows — a
  stale bank list may name a since-deactivated account
- Gate the loading branch on `fetchStatus`, not `isPending` alone: a disabled query
  (`enabled: false`) is pending forever, so `isPending` alone renders a permanent "Loading…"
- Put the error branch **before** the loading guard, and never `or` the guard with a condition that
  only a success can clear. `OnboardingPage` guarded on `isPending || activeStep === null` with
  `activeStep` seeded from a successful status read, so a failed read animated a skeleton forever and
  the error branch below it was dead code. Ordering is the fix; a test that renders the failure and
  asserts the error copy is what catches it
- `unwrap`'s `fallbackMessage` is user-visible copy, so write a sentence — "Failed to load the owner
  list", never `'owners'`. It surfaces whenever the server body carries no `detail` or `title`

There is no build gate for this: a missing branch has no syntax to scan for, so
`SpaRequestExecutionTests` cannot see it. Cover each auxiliary read's error state with a test
(`server.use(http.get(…, () => HttpResponse.error()))`) — that test is the only enforcement.

A test that only asserts the error _heading_ is not that enforcement: the heading usually survives
the exact regression you are guarding against. Fault-inject a body carrying a `detail` and a
`correlationId`, and assert both the mapped message and `Reference: <id>` — then confirm the test
actually goes red with the branch reverted.

---

## Component file conventions

- All components `.tsx`, all hooks/utilities `.ts`
- Feature components colocated with their hooks in `web/src/features/{feature}/`
- Design primitives in `web/src/design/`, exported from `web/src/design/index.ts`
- App-level shared components (page scaffolds, modals, the record quick-switch) in `web/src/components/`
- Pure cross-feature utilities and hooks (`.ts`) in `web/src/lib/`
- Tests colocated: `Component.test.tsx` beside `Component.tsx`
- Path alias: `@/` always — never relative `../../`
- A form's save button is `type="submit"` and never calls the save from `onClick`. `Button` defaults
  to `type="button"`, and a click handler skips both Enter in a field and the fields' own `required`,
  `type="email"` and `min`/`max`/`step` checks, so invalid values reach the server (#561). A dialog
  with fields passes its handler to `Modal`'s `onSubmit`, which makes the body and the footer one
  form; its body is then a `div`, never a second `<form>`. A `step` must admit every value the field
  stores: a percentage kept in basis points takes `step="0.01"`.
- A dialog that posts or moves money is the one exception to that rule (#711): it has no form and
  saves only from its button, never from Enter in a field, because a stray Enter must never post or
  move money. Its button runs `reportFirstInvalidField(body)` from `@/lib/fieldConstraints` before
  sending anything, so the fields' own constraints still run: the first failing field shows the
  browser's message, takes focus, and nothing is sent. Enter on the focused button is the keyboard
  path. The money dialogs are refund check, apply, late-fee override, editing a lease (its lease rent and
  end date), editing an owner (its management-fee rate and reserve floor), transfer of ownership, and bank adjustment (a bank fee, a transfer, a PM contribution, a fee sweep, an owner contribution or a vendor payment); a new one follows the same rule and adds no `onKeyDown` handler that saves. The
  rule is for dialogs, not the ledger composer: recording a payment there submits on Enter in the
  amount by design, because that Enter is the third interaction of the record-payment budget

---

## Test patterns

**Vitest + Testing Library + MSW.** Config in `web/vite.config.ts`; setup in `web/src/test/setup.ts`.

```tsx
// Component test
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "@/test/mocks/server";
import { http, HttpResponse } from "msw";

test("records a payment", async () => {
  server.use(
    http.post("/api/accounting/tenants/:id/payments", () =>
      HttpResponse.json({ id: "uuid", amount: 100 }),
    ),
  );

  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <LedgerComposer tenantId="test-id" />
    </QueryClientProvider>,
  );

  await userEvent.type(screen.getByLabelText("Amount"), "100");
  await userEvent.keyboard("{Enter}");
  expect(await screen.findByText("$100.00")).toBeInTheDocument();
});
```

- Never mock `fetch` directly — always MSW
- Wrap with `QueryClientProvider` with `retry: false` (prevents test retries on expected errors)
- `server.use(…)` per-test for happy path; `server.use(http.get(…, () => HttpResponse.error()))` for error states
- `afterEach(() => server.resetHandlers())` is in setup.ts — don't repeat it
- setup.ts holds every test open until each request it sent has reached the mock server, then resets
  the handlers (`web/src/test/requestLeakGuard.ts`, #488). msw resolves a request's handlers a few
  ticks after the send, so a test ending inside that gap used to have its request answered by the
  next test's handlers. A test fails with "sent a request that never reached the mock server" only
  when one never arrives. The guard covers dispatch, not completion — still wait for what a request
  produces before asserting on it
- The suite runs in `America/New_York` (`test.env` in `vite.config.ts`), and setup.ts starts every
  test at 22:00 today there, when the UTC date is already tomorrow's (#643). "Today" taken by slicing
  `new Date().toISOString()` is then the wrong day in every test, on every machine and in CI, so test
  a date by its local value and never pin `TZ=UTC` to make one pass. Only `Date` is faked, and it keeps
  moving, so timers and waits behave as usual. To start a test at another instant, call
  `vi.setSystemTime(…)` in it (the clock moves on from there). A test that fakes timers itself replaces
  the clock until the next test, and its clock starts frozen at that 22:00, not at real time
- "Today" for the books is the organization's, in the zone its settings keep (#642, ADR-037), not the
  viewer's and not UTC's. `useOrgToday()` returns it once the settings read succeeds; a surface that
  posts money defaults its date to it and blocks the write while it is pending or failed, as it would
  for any other prerequisite read. The default MSW handler answers that read with
  `ORG_SETTINGS` (Eastern), so to prove a surface follows the zone and not the viewer, serve another
  zone at an instant where the two disagree (06:30 UTC on 1 Nov 2026 is 31 Oct in Los Angeles and
  1 Nov in New York). Playwright pins the browser to `America/New_York`, and a spec's own "today"
  comes from `orgToday()` in `e2e/helpers.ts`, because the spec runs in Node on CI's UTC clock
- **MSW takes the first matching handler**, so a per-test override goes before the shared set:
  `server.use(http.get('/api/x', …503), ...baseHandlers())`. The other order leaves the base handler
  winning, and the test passes against the happy path it meant to break.
- **Unhandled requests bypass MSW and fail**, so a component test that never stubs one of its queries
  asserts against an error state it didn't intend. When touching a component test, list every query
  the component issues and confirm each has a handler.
- **jsdom has no layout, so `Element.scrollIntoView` throws** and takes down the whole render. Stub
  it in `web/src/test/setup.ts`, never with an optional call in app code.
- **The SPA mounts under `StrictMode`, so an effect runs twice in dev.** A ref counted inside an
  effect over-counts in the browser while jsdom passes. Derive from state set in an event handler,
  and render such a test under `<StrictMode>`.
- **React Router reuses a route element across a param or query change**, so a `useState(fromUrl)`
  initializer keeps the old value. Key the child on `location.key`.
- **History state survives reload and back/forward.** Gate one-shot state on
  `useNavigationType() === NavigationType.Push` (the enum member, or oxlint fails the build). A
  `createMemoryRouter` test starts with a POP, so navigate to prove the PUSH path.
- **Playwright's `getByRole('option')` also matches the `<select>` options of the page behind a
  dialog.** Scope palette queries to `getByRole('dialog', { name: 'Command palette' })`, assert row
  labels with `toHaveText`, and anchor URL patterns.
- **The tenant ledger lists only `tenant_receivable` and `tenant_prepayments` lines.** Deposit
  collection, application and refunds never appear as rows; deposits show only in the header's
  "Deposit held".

---

## Banned patterns

| Pattern                                      | Use instead                                                  |
| -------------------------------------------- | ------------------------------------------------------------ |
| `toFixed(2)` for display                     | `formatMoney(value)` or `<Money value={n} />`                |
| `Intl.NumberFormat` inline                   | `formatMoney` / `<Money>`                                    |
| Hardcoded color values                       | CSS tokens: `var(--text)`, `var(--surface)`, etc.            |
| Color as sole status indicator               | `<Badge tone={…} dot>` (always `dot` or `icon`)              |
| `fetch(…)` for API calls                     | Generated named SDK functions from `@/api`                   |
| `if (error \|\| !data) throw new Error(…)`   | `unwrap(call, fallbackMessage)` from `@/api`                 |
| `query.data?.length ?? 0` in rendered copy   | Branch on `isSuccess` / `isError` / pending separately       |
| `?? fallback` on an unresolved query value   | Block the control until the read succeeds                    |
| Terse `unwrap` fallbacks (`'owners'`)        | A sentence — the fallback is user-visible error copy         |
| `isPending` alone on a disabled query        | Check `fetchStatus` too, or it loads forever                 |
| `useState(record)` reset in a `useEffect`    | `useDraft(stored)` from `@/lib/useDraft`                     |
| `EmptyState` for a query error               | `<ApiErrorNotice error={…}>` + retry (keeps the support ref) |
| A hand-rolled `Retry` button beside an error | `<ErrorAction error={…} onRetry={…} retrying={…} />`         |
| `EmptyState` for a failed content region     | `<QueryErrorState query={…} title fallback />`               |
| A private `unwrap` in a feature/lib module   | `unwrap` from `@/api` — a local one drops the support ref    |
| `URL.createObjectURL` + anchor click         | `download(call, filename)` from `@/api`                      |
| `document.cookie` reads outside `api/`       | The XSRF interceptor in `api/client.ts`                      |
| Hand-written API types                       | Generated named model types from `@/api`                     |
| Relative import paths `../../`               | `@/design`, `@/components`, `@/api`, `@/lib`, `@/features/…` |
| Ad-hoc `font-variant-numeric`                | `<td className="num">` / `<Money>` / `className="pf-num"`    |
| New CSS custom properties in feature CSS     | Add to `web/src/design/tokens.css` only                      |
| `onClick={submit}` on a form's save button   | `type="submit"`; a dialog passes `onSubmit` to `Modal`       |
| An `onKeyDown` Enter that posts money        | Button-only save; `reportFirstInvalidField` first (#711)     |
| `toISOString().slice(0, 10)` as "today"      | `useOrgToday()` from `@/lib/orgCalendar` (#642)              |
| Direct `fetch` for XSRF-protected endpoints  | Generated write functions (XSRF is configured automatically) |
| Bare header `div` inside a `role="listbox"`  | Wrap the run in `<div role="group" aria-label>`              |
| Visual-only selection in a `combobox` list   | `aria-activedescendant` → the selected option's `id`         |
| `var(--x)` naming no token in tokens.css     | Define it there; an unknown name drops the rule              |
