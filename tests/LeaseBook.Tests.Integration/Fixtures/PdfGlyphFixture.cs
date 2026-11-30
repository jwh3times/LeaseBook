namespace LeaseBook.Tests.Integration.Fixtures;

/// <summary>
/// Text no deployed PDF font can draw, for the tests that prove the missing-glyph guard still fails a
/// render with an actionable error (ADR-059, #876).
/// </summary>
internal static class PdfGlyphFixture
{
    /// <summary>
    /// U+13000 EGYPTIAN HIEROGLYPH A001. Lato and every bundled fallback (Noto Sans Arabic, Hebrew and
    /// CJK SC) lack it, so no fallback can rescue it. A check mark or a Han name no longer works here:
    /// Noto Sans CJK SC draws both. Should a future font cover this one too, these tests go green on the
    /// render and red on their assertion; pick another character none of the fonts has.
    /// </summary>
    public const string Unsupported = "\U00013000";
}
