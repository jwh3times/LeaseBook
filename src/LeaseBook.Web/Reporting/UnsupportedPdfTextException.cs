using QuestPDF.Drawing.Exceptions;

namespace LeaseBook.Web.Reporting;

/// <summary>An actionable PDF failure carrying only safe, document-specific guidance.</summary>
internal sealed class UnsupportedPdfTextException : Exception
{
    private UnsupportedPdfTextException(string message) : base(message) { }

    public static byte[] Render(Func<byte[]> render, string guidance)
    {
        try
        {
            return render();
        }
        // QuestPDF 2026.9.2 uses the same exception type for several drawing failures. Match the
        // fixed end of its missing-glyph report, outside the part that can contain document text.
        catch (DocumentDrawingException exception) when (exception.Message.EndsWith(
            "generation continues and missing glyphs are rendered as replacement characters or empty areas.",
            StringComparison.Ordinal))
        {
            throw new UnsupportedPdfTextException(guidance);
        }
    }
}
