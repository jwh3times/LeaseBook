### Added

- Names in Simplified and Traditional Chinese, Japanese, Korean, Arabic and Hebrew now render in
  owner statements, compliance-pack covers and refund checks on both pre-printed and blank stock,
  instead of being refused as unsupported text. Arabic and Hebrew read right to left beside Latin
  text and numbers, and shared Han characters use Simplified Chinese forms.

### Changed

- Text that none of the bundled fonts can draw is still refused with the actionable
  unsupported-text message; emoji are not yet covered.
- Arabic in a fixed-height check field, such as the payee line, prints smaller so that it fits.
- The first build on a machine downloads the Chinese, Japanese and Korean font (about 33 MB) and
  checks it against a pinned hash, so it needs network access; later builds reuse a local cache.
