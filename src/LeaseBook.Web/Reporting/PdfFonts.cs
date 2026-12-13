using QuestPDF.Drawing;
using QuestPDF.Fluent;
using QuestPDF.Infrastructure;

namespace LeaseBook.Web.Reporting;

/// <summary>
/// The fonts every LeaseBook PDF draws text with (#876, ADR-059): Lato first, then bundled fallbacks
/// for Arabic, Hebrew and Chinese, Japanese and Korean, so names keep their original writing system.
/// <para>
/// The fallbacks are embedded in this assembly (<c>Reporting/Fonts/PdfFonts.targets</c>) and registered
/// from there, never found on the host, so a document renders the same in dev, CI and the chiseled
/// image. A character none of them can draw still fails the render: <see cref="QuestPdfSetup"/> keeps
/// the missing-glyph guard on, and <see cref="UnsupportedPdfTextException"/> turns it into an
/// actionable error.
/// </para>
/// <para>
/// Han characters shared between the CJK languages take Simplified Chinese forms: untagged text has no
/// language to choose by, and the SC face draws its region's forms by default. Noto Sans CJK SC also
/// carries the Traditional Chinese, Japanese kana and Korean Hangul repertoires, so one face covers all
/// four languages.
/// </para>
/// </summary>
internal static partial class PdfFonts
{
    /// <summary>The fallback chain, in the order QuestPDF tries each family for a character.</summary>
    internal static readonly IReadOnlyList<string> Families =
        ["Lato", "Noto Sans Arabic", "Noto Sans Hebrew", "Noto Sans CJK SC"];

    /// <summary>The embedded font files, each a regular and a bold face of one fallback family.</summary>
    internal static readonly IReadOnlyList<string> EmbeddedFiles =
    [
        "NotoSansArabic-Regular.ttf", "NotoSansArabic-Bold.ttf",
        "NotoSansHebrew-Regular.ttf", "NotoSansHebrew-Bold.ttf",
        "NotoSansCJKsc-Regular.otf", "NotoSansCJKsc-Bold.otf",
    ];

    private const string ResourcePrefix = "LeaseBook.Web.Reporting.Fonts.";

    private static readonly string[] FamilyArray = [.. Families];

    // Registration must run exactly once per process: registering a face twice lists it twice.
    private static readonly Lazy<bool> Registered = new(RegisterEmbedded, LazyThreadSafetyMode.ExecutionAndPublication);

    /// <summary>A page's default text style with the fallback chain applied.</summary>
    internal static TextStyle WithFallbacks(this TextStyle style) => style.FontFamily(FamilyArray);

    /// <summary>Registers the embedded fallback faces with QuestPDF. Idempotent and thread-safe.</summary>
    internal static void EnsureRegistered() => _ = Registered.Value;

    private static bool RegisterEmbedded()
    {
        var assembly = typeof(PdfFonts).Assembly;

        // The list and PdfFonts.targets must agree: a face embedded but not listed here would never be
        // registered, and nothing would say so.
        var unlisted = assembly.GetManifestResourceNames()
            .Where(name => name.StartsWith(ResourcePrefix, StringComparison.Ordinal)
                && (name.EndsWith(".ttf", StringComparison.Ordinal) || name.EndsWith(".otf", StringComparison.Ordinal)))
            .Select(name => name[ResourcePrefix.Length..])
            .Except(EmbeddedFiles, StringComparer.Ordinal)
            .ToList();
        if (unlisted.Count > 0)
        {
            throw new InvalidOperationException(
                $"PDF fonts embedded but not listed in {nameof(PdfFonts)}.{nameof(EmbeddedFiles)}: {string.Join(", ", unlisted)}.");
        }

        foreach (var file in EmbeddedFiles)
        {
            // A missing face would only show up as a failed render of the first name that needs it,
            // so a build that lost one fails the first PDF of any kind instead.
            using var stream = assembly.GetManifestResourceStream(ResourcePrefix + file)
                ?? throw new InvalidOperationException($"The PDF font {file} is not embedded in {assembly.GetName().Name}.");
            FontManager.RegisterFontFromStream(stream);
        }

        return true;
    }
}
