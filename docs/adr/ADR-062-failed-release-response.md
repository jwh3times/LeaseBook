# ADR-062: Return a failed release only when the books are proven sound

- **Status:** Accepted
- **Date:** 2026-12-24
- **Deciders:** Jerry Holland

## Context

[ADR-061](ADR-061-private-staging-images.md) stopped a failed production release and left everything
to an operator. That is right when the ledger or organization isolation is in doubt. It is slow for
an ordinary broken build, where the previous release is healthy and works on the new schema.

It also did too little for a confirmed failure. An app that posts to a broken ledger, or serves
private data to a visitor, kept running until a person acted. One failed check could not be told from
another: `check-invariants` returned the same exit code for a violation as for a refused connection.

## Decision

The deployment script answers a failure by what is proven, and the strictest answer wins.

| Proven                                                                                                                    | Response                                                    |
| ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| The new app is not ready or is unhealthy, the books are clean, and the previous release was healthy and proven compatible | Return to the previous release, verify it, fail the release |
| A trust invariant is violated, or a private endpoint answered a visitor                                                   | Stop every revision                                         |
| Anything else, any doubt about the rows above included                                                                    | Halt for an operator                                        |

- **The books are checked before a return**, by the previous release as the read-only ops role. The new
  release may be too broken to run its own check.
- **Compatible means rehearsed.** No migration in the release needs review, the rehearsal saw no
  change to existing tables, and it returned the exact pair from a startup, readiness and smoke
  failure. The approver reads the result before approving, and the script acts on that same result.
- **A violation has its own exit code**, 3, returned only by a sweep that finished. Every other
  failure halts.
- **Stopping deactivates the revisions.** No replica remains to serve, post or run a scheduled job. No
  read has been shown to be safe on broken books, so none is offered. Nothing is deleted.
- **Resuming needs a person.** The script refuses a stopped production unless the operator has named
  the exact stopped revision and the books pass a fresh check. The release identity cannot activate a
  revision.
- **One return, never a second.** A return that fails its own verification halts or stops.
- **A migration is never reversed**, and posted history is never changed. The return replaces the app
  image only.

## Consequences

An ordinary bad build costs minutes, without a person. The release still fails, so nobody mistakes the
return for a success.

Many releases will not qualify. An index on an existing table, or any raw SQL, needs review and so
halts as before. That is the price of returning only where compatibility was shown.

A confirmed failure takes the whole app down for every organization, including those whose books are
sound. A narrower stop would need proof of which paths and organizations are unaffected, and there is
none yet.

A serving release older than exit code 3 reports a violation as an unexplained failure. It halts
instead of stopping.

Azure's side is unproven. The rehearsal runs the real script and images against a stand-in for `az`.
The first hosted acceptance must confirm four things. Where Azure differs, the script halts or says
production may still be serving. It never returns or accepts.

- A failed job execution reports its container's exit code.
- An update whose app never starts still answers with the new revision's name.
- Single-revision mode deactivates that failed revision after the return.
- Deactivating the only active revision leaves none running, and the last ready revision keeps its name.

## Revisit trigger

Reopen when a confirmed failure stops organizations it did not affect, when an automatic return is
followed by any correction to the books, or when Azure's hosted behavior differs from the stand-in.
