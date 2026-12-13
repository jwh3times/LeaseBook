using System.IO.Compression;
using LeaseBook.Modules.Accounting.Features.Ledgers;
using LeaseBook.Modules.Payments.Domain;
using LeaseBook.Modules.Payments.Features.RefundChecks;
using LeaseBook.SharedKernel;
using LeaseBook.Web.Payments;
using LeaseBook.Web.Reporting;
using QuestPDF.Drawing;
using Shouldly;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;

namespace LeaseBook.Tests.Integration;

/// <summary>
/// #876: names in Simplified and Traditional Chinese, Japanese, Korean, Arabic and Hebrew render in every
/// PDF LeaseBook produces — the owner statement, the compliance-pack cover, and refund checks on pre-printed
/// and blank stock — through the bundled fallback fonts behind Lato (<see cref="PdfFonts"/>). Each case is
/// read back from the rendered bytes letter by letter: which font drew each character, the order the
/// characters land in from left to right, Arabic's contextual forms, and that the text stays inside the
/// field it was placed in. A successful render alone would prove none of that.
/// <para>
/// Two artifacts of how the PDF backend writes text shape the assertions. Noto Sans CJK SC has CFF
/// outlines, which the backend embeds as a Type3 font, so its letters carry no font name; it is the only
/// CFF face in the chain (Lato and the other fallbacks are TrueType), so "Type3" identifies it. And the
/// backend maps each glyph back to text through the font's own character map, so a glyph several code
/// points share can come back as another of them. Arabic returns as its contextual presentation forms,
/// which is the evidence of shaping; 山 and 田 return as the Kangxi radicals ⼭ and ⽥, which the font
/// draws with the very same glyphs. The expected strings below are those exact code points. (The test
/// host runs with invariant globalization, so NFKC normalization, which would fold both back, is not
/// available to compare with instead.)
/// </para>
/// </summary>
public sealed class PdfScriptCoverageTests
{
    private const string CjkFace = "Type3";

    /// <summary>
    /// "محمد حسن" as shaped glyphs, left to right: ن final, س medial, ح initial; then د final, م medial,
    /// ح medial, م initial. Unshaped text would come back as the isolated base letters instead, and text laid
    /// out in typed order would start with م. Noto draws the final ن as a dotless base plus a separate dot:
    /// the base reads back as U+FB9F, the dotless final form it shares, and the dot as one mark glyph with
    /// no text of its own (<see cref="Sample.Marks"/>).
    /// </summary>
    private const string ArabicShaped = "\uFB9F\uFEB4\uFEA3\uFEAA\uFEE4\uFEA4\uFEE3";

    /// <summary>
    /// A representative name; the code points it reads back as from left to right; its font; and how many
    /// mark glyphs (a letter's dots drawn on their own) it carries, which read back as U+0000.
    /// </summary>
    public sealed record Sample(string Text, string LeftToRight, string Font, int Marks = 0);

    private static readonly Dictionary<string, Sample> Samples = new()
    {
        ["Simplified Chinese"] = new("王晓明", "王晓明", CjkFace),
        ["Traditional Chinese"] = new("陳美玲", "陳美玲", CjkFace),
        // 山 and 田 share their glyphs with the Kangxi radicals U+2F2D and U+2F65, which is how they read back.
        ["Japanese"] = new("山田さくら", "\u2F2D\u2F65さくら", CjkFace),
        ["Korean"] = new("김민준", "김민준", CjkFace),
        // Right to left: the first letter of the name lands rightmost.
        ["Arabic"] = new("محمد حسن", ArabicShaped, "NotoSansArabic", Marks: 1),
        ["Hebrew"] = new("דוד כהן", "ןהכדוד", "NotoSansHebrew"),
    };

    private const string Mark = "\0";

    /// <summary>
    /// The smallest a name may print in a document that does not fit text to a fixed box (the owner
    /// statement and the compliance-pack cover).
    /// </summary>
    private const double MinimumPointSize = 6;

    /// <summary>
    /// A refund check's fixed fields print at their nominal size in every script (#882). The fallback faces
    /// declare taller lines than Lato (Noto Sans Arabic about 2.1 em against 1.2), so a field fitted by its
    /// line height would shrink their text though the ink fits: Arabic printed at 7.55 pt in the 11 pt payee
    /// line and 6.62 pt in the memo, and Hebrew and CJK shrank in the memo too.
    /// </summary>
    private const double FieldPointSize = 11;

    private const double SizeTolerance = 0.05;

    public static TheoryData<string> Languages() => [.. Samples.Keys];

    // A box in top-of-page points, the way the renderers place fields.
    private sealed record Box(double Left, double Top, double Width, double Height);

    // ─── The fonts ─────────────────────────────────────────────────────────────

    [Fact]
    public void A_regular_and_a_bold_face_of_each_fallback_are_registered_and_the_only_cjk_face_is_simplified_chinese()
    {
        QuestPdfSetup.Ensure();
        var faces = FontManager.GetRegisteredFonts()
            .Where(f => f.FamilyName.StartsWith("Noto", StringComparison.Ordinal))
            .Select(f => $"{f.FamilyName} {(int)f.Weight}{(f.IsItalic ? " italic" : "")}")
            .Order(StringComparer.Ordinal)
            .ToList();

        // A regular and a bold face of each fallback, and exactly one CJK face: the SC one. Untagged text
        // has no language to choose a regional face by, so the face itself decides the forms of shared Han.
        faces.ShouldBe(
        [
            "Noto Sans Arabic 400", "Noto Sans Arabic 700",
            "Noto Sans CJK SC 400", "Noto Sans CJK SC 700",
            "Noto Sans Hebrew 400", "Noto Sans Hebrew 700",
        ]);
    }

    [Fact]
    public void Registration_is_idempotent()
    {
        QuestPdfSetup.Ensure();
        var before = FontManager.GetRegisteredFonts().Count;

        QuestPdfSetup.Ensure();
        PdfFonts.EnsureRegistered();

        FontManager.GetRegisteredFonts().Count.ShouldBe(before);
    }

    // ─── Each document, each language ──────────────────────────────────────────

    [Theory]
    [MemberData(nameof(Languages))]
    public void An_owner_name_renders_in_the_owner_statement(string language)
    {
        var sample = Samples[language];
        var pdf = StatementPdf.Render(StatementOutputTests.BuildTestView() with { OwnerName = sample.Text });

        // The owner sits in the header's right-hand column (240 pt wide, inside the 40 pt margin), in bold.
        AssertRendered(pdf, sample, new Box(612 - 40 - 240, 40, 240, 40), bold: true);
    }

    [Theory]
    [MemberData(nameof(Languages))]
    public void A_trust_bank_name_renders_on_the_compliance_pack_cover(string language)
    {
        var sample = Samples[language];
        var pdf = CompliancePackCover(sample.Text);

        AssertRendered(pdf, sample, new Box(612 - 40 - 240, 40, 240, 40), bold: true);
    }

    [Theory]
    [MemberData(nameof(Languages))]
    public void A_payee_renders_inside_its_fields_on_a_pre_printed_stock_check(string language)
    {
        var sample = Samples[language];
        var check = Check with { PayeeName = sample.Text, AddressLines = [sample.Text, "412 Oakmont Ave", "Asheville, NC 28801"] };
        var pdf = RefundCheckPdf.Render(check, 0m, 0m);

        // RefundCheckPdf.Render's fixed boxes: the payee line and the window-envelope address block.
        AssertRendered(pdf, sample, new Box(72, 86, 380, 16), bold: false, pointSize: 11);
        AssertRendered(pdf, sample, new Box(72, 150, 300, 58), bold: false, pointSize: 11);
        StubPayees(pdf, sample).ShouldBe(2, "each stub repeats the payee");
    }

    [Theory]
    [MemberData(nameof(Languages))]
    public void A_payee_organization_and_bank_render_inside_their_fields_on_a_blank_stock_check(string language)
    {
        var sample = Samples[language];
        var check = Check with { PayeeName = sample.Text, AddressLines = [sample.Text, "412 Oakmont Ave", "Asheville, NC 28801"] };
        var stock = Stock with { OrganizationName = sample.Text, BankName = sample.Text };
        var pdf = RefundCheckPdf.RenderBlank(check, stock);

        // RefundCheckPdf.RenderBlank's fixed boxes: the payee line, the window-envelope address block, the
        // drawer block (the organization's name, in bold) and the bank's name.
        AssertRendered(pdf, sample, new Box(104, 76, 348, 16), bold: false, pointSize: 11);
        AssertRendered(pdf, sample, new Box(72, 122, 300, 54), bold: false, pointSize: 11);
        AssertRendered(pdf, sample, new Box(36, 14, 260, 54), bold: true, pointSize: 11);
        AssertRendered(pdf, sample, new Box(306, 14, 156, 28), bold: false, pointSize: 9);
        StubPayees(pdf, sample).ShouldBe(2, "each stub repeats the payee");

        // The drawer block's address lines share its box with the name, so they get a render of their own.
        var addressed = RefundCheckPdf.RenderBlank(Check, Stock with { OrganizationAddress = [sample.Text, "Asheville, NC 28801"] });
        AssertRendered(addressed, sample, new Box(36, 14, 260, 54), bold: false, pointSize: 9);
    }

    [Fact]
    public void Multi_line_fields_full_of_fallback_text_print_at_their_own_size()
    {
        // #882: each of these only fits at full size with the compact line height. Three Arabic lines at
        // Noto's 2.1 em would need about 69 pt in an 11 pt address block of 54 or 58 pt; a wrapped Arabic bank
        // name at 9 pt about 38 pt of a 28 pt box; and two Arabic drawer-address lines under a Latin name about
        // 62 pt of 54. A one-line sample fits either way, so it cannot show the field took the compact height.
        var sample = Samples["Arabic"];
        var check = Check with { AddressLines = [sample.Text, sample.Text, sample.Text] };
        var bankName = string.Join(' ', Enumerable.Repeat(sample.Text, 5));
        var stock = Stock with { BankName = bankName };

        var prePrinted = RefundCheckPdf.Render(check, 0m, 0m);
        AssertSize(prePrinted, sample, new Box(72, 150, 300, 58), copies: 3, pointSize: 11);
        // The compact line height itself, not just a fit: measured, the lines sit 11 pt x the line height plus
        // about 0.75 pt apart (11.75, 12.85, 13.95 and 15.05 pt at 1.0, 1.1, 1.2 and 1.3 em), so 1.2 em is 13.95.
        var baselines = SampleLetters(prePrinted, sample, new Box(72, 150, 300, 58))
            .Select(l => Math.Round(l.StartBaseLine.Y, 1)).Distinct().OrderDescending().ToList();
        baselines.Count.ShouldBe(3);
        baselines.Zip(baselines.Skip(1), (upper, lower) => upper - lower)
            .ShouldAllBe(gap => Math.Abs(gap - 13.95) < 0.15, "address lines should sit the compact 1.2 em apart");
        var blank = RefundCheckPdf.RenderBlank(check, stock);
        AssertSize(blank, sample, new Box(72, 122, 300, 54), copies: 3, pointSize: 11);
        AssertSize(blank, sample, new Box(306, 14, 156, 28), copies: 5, pointSize: 9);

        var drawer = RefundCheckPdf.RenderBlank(Check, Stock with { OrganizationAddress = [sample.Text, sample.Text] });
        AssertSize(drawer, sample, new Box(36, 14, 260, 54), copies: 2, pointSize: 9);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void A_payee_too_long_for_its_line_still_shrinks_to_fit_it(bool blankStock)
    {
        // #882's compact line height lets a short name print at full size; it must not stop a long one shrinking.
        var sample = Samples["Arabic"];
        var name = string.Join(' ', Enumerable.Repeat(sample.Text, 12));
        var check = Check with { PayeeName = name };
        var pdf = blankStock ? RefundCheckPdf.RenderBlank(check, Stock) : RefundCheckPdf.Render(check, 0m, 0m);
        var field = blankStock ? new Box(104, 76, 348, 16) : new Box(72, 86, 380, 16);

        var letters = SampleLetters(pdf, sample, field);
        letters.Count.ShouldBe(12 * sample.LeftToRight.Length, "every letter of the long name should print in the payee line");
        letters.ShouldAllBe(l => FitsIn(l, field), $"the name should stay inside its field {field}");
        letters.ShouldAllBe(l => l.PointSize < FieldPointSize - 1, "a name too long for the line should shrink to fit it");
    }

    public static TheoryData<string, bool> VowelledFields() => new()
    {
        { "memo", false }, { "memo", true }, { "payee", false }, { "payee", true },
    };

    [Theory]
    [MemberData(nameof(VowelledFields))]
    public void Arabic_marks_below_the_letters_may_hang_at_most_two_points_below_a_full_size_field(
        string fieldName, bool blankStock)
    {
        // #882, accepted by the maintainer: the compact line height is Lato's 1.2 em, far tighter than Noto Sans
        // Arabic's 2.1, and QuestPDF sets the text low in it. Marks below the letters (kasra, hamza below) then
        // hang below the field: fully vowelled, by about 1.7 pt in the 14 pt memo. That keeps Arabic at full
        // size, where fitting the ink would print it at 6.6 pt. The marks may touch the rule printed 1 pt under
        // a blank-stock field, but no more than 2 pt down they stay clear of every next field (the nearest is
        // 4 pt below) and of the MICR clear band. The top of the ink stays inside the field.
        const string Vowelled = "مُحَمَّدٌ إِبْرَاهِيمُ";
        const double Hang = 2;
        var check = fieldName == "memo" ? Check with { Memo = Vowelled } : Check with { PayeeName = Vowelled };
        var pdf = blankStock ? RefundCheckPdf.RenderBlank(check, Stock) : RefundCheckPdf.Render(check, 0m, 0m);
        var field = (fieldName, blankStock) switch
        {
            ("memo", false) => new Box(54, 212, 280, 14),
            ("memo", true) => new Box(68, 180, 232, 14),
            ("payee", false) => new Box(72, 86, 380, 16),
            _ => new Box(104, 76, 348, 16),
        };

        // Every Arabic glyph on the check face is this field's: no other face field holds Arabic here, and
        // the stubs, which repeat it, start at 270 pt. So a mark hanging far below the field is still checked.
        var letters = Letters(pdf)
            .Where(l => (l.FontName ?? "").Contains("NotoSansArabic", StringComparison.Ordinal) && 792 - l.BoundingBox.Top < 252)
            .ToList();
        letters.Count.ShouldBeGreaterThan(10, $"the {fieldName}'s letters and marks should print in its field");
        letters.ShouldAllBe(l => Math.Abs(l.PointSize - FieldPointSize) < SizeTolerance,
            $"the {fieldName} should print at its field's {FieldPointSize} pt");
        var hanging = new Box(field.Left, field.Top, field.Width, field.Height + Hang);
        letters.ShouldAllBe(l => FitsIn(l, hanging), $"the ink should stay inside {field}, marks hanging at most {Hang} pt");
    }

    [Theory]
    [MemberData(nameof(Languages))]
    public void A_memo_prints_at_its_field_size_on_both_stocks(string language)
    {
        // #882: the memo's 14 pt box is the tightest field, the one where Hebrew and CJK shrank too.
        var sample = Samples[language];
        var check = Check with { Memo = sample.Text };

        AssertRendered(RefundCheckPdf.Render(check, 0m, 0m), sample, new Box(54, 212, 280, 14), bold: false, pointSize: 11);
        AssertRendered(RefundCheckPdf.RenderBlank(check, Stock), sample, new Box(68, 180, 232, 14), bold: false, pointSize: 11);
    }

    // ─── Mixed direction ───────────────────────────────────────────────────────

    /// <summary>
    /// Right-to-left names beside Latin text and numbers, in a check's memo field, laid out by the Unicode
    /// bidirectional algorithm. The trailing number follows the right-to-left run, so it joins that run and
    /// lands to its left: "Unit 4B", then "2026", then the name read right to left. A renderer laying the
    /// characters out in typed order would put the name's first letter leftmost and the number last.
    /// </summary>
    [Theory]
    [InlineData("Unit 4B محمد حسن 2026", "Unit4B2026" + ArabicShaped, 1, false)]
    [InlineData("Unit 4B محمد حسن 2026", "Unit4B2026" + ArabicShaped, 1, true)]
    [InlineData("Apt 12 דוד כהן 3", "Apt123ןהכדוד", 0, false)]
    [InlineData("Apt 12 דוד כהן 3", "Apt123ןהכדוד", 0, true)]
    public void Mixed_direction_text_reads_in_bidirectional_order_inside_the_memo_field(
        string memo, string leftToRight, int marks, bool blankStock)
    {
        var check = Check with { Memo = memo };
        var pdf = blankStock ? RefundCheckPdf.RenderBlank(check, Stock) : RefundCheckPdf.Render(check, 0m, 0m);
        var field = blankStock ? new Box(68, 180, 232, 14) : new Box(54, 212, 280, 14);

        var letters = Inside(Letters(pdf), field, slack: 4).ToList();
        Visible(LeftToRight(letters)).ShouldBe(leftToRight, $"the memo should read back as {Codes(leftToRight)}");
        letters.Count(l => l.Value == Mark).ShouldBe(marks);
        // Lato stays first in the chain: the fallbacks draw only what it cannot.
        letters.Where(l => l.Value.All(char.IsAsciiLetterOrDigit)).ShouldAllBe(
            l => (l.FontName ?? "").Contains("Lato", StringComparison.Ordinal), "Latin text should stay in Lato");
        letters.ShouldAllBe(l => FitsIn(l, field), $"the memo should stay inside its field {field}");
        letters.ShouldAllBe(l => Math.Abs(l.PointSize - FieldPointSize) < SizeTolerance,
            $"the memo should print at its field's {FieldPointSize} pt");
    }

    // ─── Assertions ────────────────────────────────────────────────────────────

    private static void AssertRendered(byte[] pdf, Sample sample, Box field, bool bold, double? pointSize = null)
    {
        var expected = sample.LeftToRight;
        // Everything the sample can draw, near the field; a letter drawn outside the field still counts
        // here, so the containment check below can fail rather than overlook it.
        var letters = Inside(Letters(pdf), field, slack: 4)
            .Where(l => l.Value == Mark || expected.Contains(l.Value, StringComparison.Ordinal))
            .ToList();

        // For Arabic this is also the proof of shaping: the expected letters are its joined forms.
        Visible(LeftToRight(letters)).ShouldBe(expected, $"the name should read back, left to right, as {Codes(expected)}");
        letters.Count(l => l.Value == Mark).ShouldBe(sample.Marks, "each separately drawn dot is one mark glyph");
        letters.ShouldAllBe(l => (l.FontName ?? "").Contains(sample.Font, StringComparison.Ordinal),
            $"every letter should come from the {sample.Font} fallback");
        if (sample.Font != CjkFace)
        {
            // The CJK face is Type3 and nameless, so only the TrueType fallbacks can show their weight.
            var weight = bold ? "-Bold" : "-Regular";
            letters.ShouldAllBe(l => (l.FontName ?? "").EndsWith(weight, StringComparison.Ordinal));
        }

        letters.ShouldAllBe(l => FitsIn(l, field), $"the name should stay inside its field {field}");
        if (pointSize is { } size)
        {
            letters.ShouldAllBe(l => Math.Abs(l.PointSize - size) < SizeTolerance,
                $"the name should print at its field's {size} pt in {field}, not shrunk to fit it");
        }
        else
        {
            letters.ShouldAllBe(l => l.PointSize >= MinimumPointSize, $"the name should stay legible in {field}");
        }
    }

    // Every letter of each copy of the sample prints in the field, inside it, at the field's size; and the
    // Latin lines sharing the field, which take the compact line height with it, stay inside it too.
    private static void AssertSize(byte[] pdf, Sample sample, Box field, int copies, double pointSize)
    {
        var letters = SampleLetters(pdf, sample, field);
        letters.Count.ShouldBe(copies * sample.LeftToRight.Length, $"every letter should print in {field}");
        letters.ShouldAllBe(l => FitsIn(l, field), $"the text should stay inside its field {field}");
        Inside(Letters(pdf), field, slack: 0).ShouldAllBe(l => FitsIn(l, field), $"everything in {field} should stay inside it");
        letters.ShouldAllBe(l => Math.Abs(l.PointSize - pointSize) < SizeTolerance,
            $"the text should print at its field's {pointSize} pt in {field}, not shrunk to fit it");
    }

    // The sample's drawn letters (not its marks) in and near a field.
    private static List<Letter> SampleLetters(byte[] pdf, Sample sample, Box field) =>
        Inside(Letters(pdf), field, slack: 4)
            .Where(l => l.Value != Mark && sample.LeftToRight.Contains(l.Value, StringComparison.Ordinal))
            .ToList();

    // The stub lines ("Payee: …") whose sample letters read as the whole name.
    private static int StubPayees(byte[] pdf, Sample sample)
    {
        var expected = sample.LeftToRight;
        return Inside(Letters(pdf), new Box(36, 270, 540, 490), slack: 0)
            .Where(l => expected.Contains(l.Value, StringComparison.Ordinal))
            .GroupBy(l => Math.Round(l.StartBaseLine.Y, 1))
            .Count(line => Visible(LeftToRight(line)) == expected);
    }

    private static bool FitsIn(Letter letter, Box field)
    {
        const double Tolerance = 0.5;
        var box = letter.BoundingBox;
        return box.Left >= field.Left - Tolerance && box.Right <= field.Left + field.Width + Tolerance
            && 792 - box.Top >= field.Top - Tolerance && 792 - box.Bottom <= field.Top + field.Height + Tolerance;
    }

    private static IEnumerable<Letter> Inside(IEnumerable<Letter> letters, Box field, double slack) =>
        letters.Where(l =>
        {
            var box = l.BoundingBox;
            var top = 792 - box.Top;
            var bottom = 792 - box.Bottom;
            return box.Right > field.Left - slack && box.Left < field.Left + field.Width + slack
                && bottom > field.Top - slack && top < field.Top + field.Height + slack
                && !string.IsNullOrWhiteSpace(l.Value);
        });

    // One line at a time, top to bottom, then left to right along it.
    private static IEnumerable<Letter> LeftToRight(IEnumerable<Letter> letters) =>
        letters.OrderByDescending(l => Math.Round(l.StartBaseLine.Y, 1)).ThenBy(l => l.StartBaseLine.X);

    // The letters as text, without spaces (PDF text carries no reliable spaces between words) or marks.
    private static string Visible(IEnumerable<Letter> letters) =>
        string.Concat(letters.Where(l => l.Value != Mark).Select(l => l.Value));

    // Code points, for a failure message a console can show whatever the script.
    private static string Codes(string text) =>
        string.Join(" ", text.EnumerateRunes().Select(r => $"U+{r.Value:X4}"));

    private static List<Letter> Letters(byte[] pdf)
    {
        using var document = PdfDocument.Open(pdf);
        document.NumberOfPages.ShouldBe(1);
        return document.GetPage(1).Letters.ToList();
    }

    // ─── Fixtures ──────────────────────────────────────────────────────────────

    private static readonly RefundCheckDocument Check = new(
        1043, new DateOnly(2026, 3, 2), "Jasmine Carter", 1450m,
        ["Jasmine Carter", "412 Oakmont Ave", "Asheville, NC 28801"], "Deposit return", "Security deposit refund");

    private static readonly BlankCheckStock Stock = new(
        "Blue Ridge Property Management LLC", ["18 Haywood St, Suite 200", "Asheville, NC 28801"],
        "First Mountain Bank", new BankMicrPrint(new BankMicrNumbers("111000012", "123456789U"), 0m, 0m));

    private static byte[] CompliancePackCover(string bankName)
    {
        var bankId = UuidV7.NewId();
        var equation = new TrustEquationRow(bankId, Book: 1200m, OwnerEquity: 1000m,
            DepositLiabilities: 0m, Prepayments: 200m, HeldPmFees: 0m, Variance: 0m);
        var pack = new CompliancePack(
            new CompliancePackCover(bankId, bankName, "trust",
                new DateOnly(2026, 1, 1), new DateOnly(2026, 3, 31), OpeningBook: 0m, equation),
            TrustLedger: [], DepositRegister: [], ReconciliationHistory: [], AuditTrail: []);

        using var archive = new ZipArchive(
            new MemoryStream(CompliancePackZip.Render(pack, "Tarheel PM", new DateTime(2026, 4, 1, 12, 0, 0, DateTimeKind.Utc))),
            ZipArchiveMode.Read);
        using var cover = archive.GetEntry(CompliancePackZip.CoverFile)!.Open();
        using var bytes = new MemoryStream();
        cover.CopyTo(bytes);
        return bytes.ToArray();
    }
}
