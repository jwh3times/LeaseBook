### Fixed

- Names and memos in Arabic, Hebrew, Chinese, Japanese and Korean now print at full size on a
  refund check, on pre-printed and blank stock. Each check field shrinks its text to fit its box by
  line height, and the fallback fonts declare taller lines than Lato, so Arabic printed at 7.6 pt in
  the 11 pt payee line and 6.6 pt in the memo, and Hebrew and CJK shrank in the memo. A field whose
  text needs a fallback font now takes Lato's line height. Text too long for its box still shrinks,
  and a check with only Latin text prints exactly as before. Arabic marks below the letters (kasra,
  hamza below) can hang up to about 2 pt below a field, touching the rule under a blank-stock field
  but clear of the next field and the MICR clear band (#882).
