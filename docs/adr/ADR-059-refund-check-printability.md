# ADR-059: Prove refund checks are printable before issuance commits

- **Status:** Accepted
- **Date:** 2026-11-29
- **Deciders:** Jerry Holland
- **Amends:** [ADR-050](ADR-050-refund-checks.md) and [ADR-051](ADR-051-blank-stock-micr-details.md).
  Issuing a new check requires a successful render with the current stock.

## Context

[ADR-050](ADR-050-refund-checks.md) posts a refund check at issue and treats printing as a separate
action. Issue [#646](https://github.com/jwh3times/LeaseBook/issues/646) exposed a gap between those
steps. A check can post even when its PDF cannot render. Missing glyphs and incomplete blank-stock
settings are two ways this can happen. Name validation alone would miss text such as check memos,
mailing addresses, and the institution name on blank stock.

## Decision

Before a new refund check's issue transaction commits, render the full PDF using the actual check
number, printable text, and current stock and settings for the bank account Accounting derives from
the held liability. If setup is incomplete or rendering fails, roll back the check and journal
posting together. The liability remains held. Printing is a separate action and uses the current
settings, so printability is verified at issue and again when staff print or reprint. Existing
issued checks use the same print path. Staff can correct print settings and retry, or use the
existing void-and-reissue workflow to correct the payee.

Keep names as entered and keep [ADR-025](ADR-025-error-contract-and-observability.md)'s missing-glyph
guard. For unsupported text, identify the blocked document and, when reliably known, the affected
field. Include a support reference. Keep the source text in its record and raw renderer diagnostics
out of the response.

The issuance safeguard and actionable errors are the first slice. [#876](https://github.com/jwh3times/LeaseBook/issues/876)
will add bundled fallback fonts for
Simplified and Traditional Chinese, Japanese, Korean, Arabic, and Hebrew, with Simplified Chinese
glyph forms for shared Han characters in untagged text. Verify the rendered output for owner
statements, the compliance pack cover, and both refund-check formats. Emoji coverage is deferred.
The text fonts are separate from the MICR geometry in [ADR-051](ADR-051-blank-stock-micr-details.md).
Previously issued statements still use their immutable artifacts under
[ADR-040](ADR-040-statement-delivery-history.md).

## Consequences

Issuance does a full render within its transaction. The resulting PDF is used for verification.
The separate print request renders again and records printing. Configuration changes after issue
can still stop a later print with an actionable error.

## Revisit trigger

Reopen this decision if production measurements show that rendering holds the issuance transaction
long enough to cause timeouts, or if a customer needs language-specific forms for shared Han
characters on financial documents.

## Addendum — the bundled fallback fonts (2026-11-30)

[#876](https://github.com/jwh3times/LeaseBook/issues/876) delivered the second slice. Behind Lato,
every PDF falls back to Noto Sans Arabic, Noto Sans Hebrew and Noto Sans CJK SC, each in regular
and bold. The CJK SC face covers all four CJK languages and gives shared Han characters their
Simplified Chinese forms. Every face is embedded in the host assembly and registered from there,
with system fonts and directory discovery both off. The two CJK faces are about 16 MB each, so they
are not committed: the build downloads them from a pinned upstream commit and fails unless each
matches its pinned SHA-256. The Arabic and Hebrew faces are committed.
`src/LeaseBook.Web/Reporting/Fonts/README.md` records each face's version, source and hash.

Consequences:

- A first build on a machine needs network access. A changed upstream file fails the build instead
  of changing the output.
- Arabic's line metrics are tall, so Arabic shrank to fit a fixed-height check field.
  [#882](https://github.com/jwh3times/LeaseBook/issues/882) gives a field whose text needs a fallback
  face Lato's line height, so it prints at full size, and leaves Lato-only fields unchanged.
- Text copied out of a PDF can differ from the entered text where a font draws several code points
  with one glyph. The record keeps the entered text.
