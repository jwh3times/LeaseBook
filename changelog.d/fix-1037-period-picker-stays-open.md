### Fixed

- The period picker on an owner statement stays open when a year or a basis is chosen, so a month can
  be chosen next. It used to close whenever that period's statement was not already loaded. While the
  statement loads, the page shows none of the previous period's figures, and **PDF** and
  **Export CSV** are unavailable (#1037).
- When an owner statement cannot be loaded, the period picker stays on the page, so another period can
  be chosen.
- An owner statement already queued for delivery is not offered for delivery again when staff look at
  another period and come back. The message no longer appears on a period it does not belong to.
- A statement export that fails after another period is chosen says which period it was for.
- The period picker offers the new year in a browser tab left open since the old one.
