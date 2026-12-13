using System.Buffers.Binary;
using System.IO.Compression;
using System.Text;
using LeaseBook.Web.Reporting;
using Shouldly;

namespace LeaseBook.Tests.Integration;

/// <summary>
/// #882: which text needs a fallback face. A refund check gives a field Lato's compact line height only when
/// its text holds a character Lato cannot draw, so the answer decides whether a field keeps printing exactly as
/// before. <see cref="PdfFonts.LatoCoverage"/> is a copy of Lato's character map, because QuestPDF cannot be
/// asked what a font covers; the drift test reads the Lato that the installed QuestPDF actually ships.
/// </summary>
public sealed class PdfFontCoverageTests
{
    [Theory]
    [InlineData("Jasmine Carter")]
    [InlineData("José Müller-Øster, Jr.")] // Latin-1 and Latin Extended
    [InlineData("Ελένη Παπαδοπούλου")] // Greek
    [InlineData("Анна Иванова")] // Cyrillic
    [InlineData("Nguyễn Thị Minh Khai")] // Vietnamese, Latin Extended Additional
    [InlineData("Suite 200 – “Main” … €1,450.00")] // dash, quotes, ellipsis, euro
    [InlineData("")]
    [InlineData(null)]
    [InlineData("Line one\nline two\t")] // control characters draw nothing
    public void Text_lato_draws_needs_no_fallback(string? text) => PdfFonts.NeedsFallback(text).ShouldBeFalse();

    [Theory]
    [InlineData("محمد حسن")] // Arabic
    [InlineData("דוד כהן")] // Hebrew
    [InlineData("王晓明")] // Simplified Chinese
    [InlineData("山田さくら")] // Japanese
    [InlineData("김민준")] // Korean
    [InlineData("Unit 4B محمد حسن 2026")] // one fallback character is enough
    [InlineData("Jasmine Carter 陳")]
    [InlineData("𠀋")] // a supplementary-plane character, read as one rune, not two surrogates
    public void Text_with_a_character_lato_lacks_needs_a_fallback(string text) => PdfFonts.NeedsFallback(text).ShouldBeTrue();

    [Fact]
    public void The_lato_coverage_table_matches_the_lato_questpdf_ships()
    {
        var faces = LatoFaces();
        var regular = CodePoints(faces["Lato-Regular.ttf"]);
        var bold = CodePoints(faces["Lato-Bold.ttf"]);
        bold.SetEquals(regular).ShouldBeTrue("Lato Regular and Bold should cover the same characters, as the table assumes");

        var actual = Ranges(regular);
        var table = PdfFonts.LatoCoverage.ToList();
        table.SequenceEqual(actual).ShouldBeTrue(
            "PdfFonts.LatoCoverage no longer matches the Lato in the installed QuestPDF. Replace it with:\n" + Format(actual));
    }

    // ─── Reading the bundled Lato ──────────────────────────────────────────────

    // QuestPDF ships its Lato faces beside the build output as one brotli-compressed archive: the magic
    // "QUESTPDF-ARCHIVE", a version byte, an entry count, then each entry as a length-prefixed name and a
    // length-prefixed file.
    private static Dictionary<string, byte[]> LatoFaces()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "questpdf_fonts_lato.br");
        File.Exists(path).ShouldBeTrue($"QuestPDF's Lato archive should be beside the tests at {path}");
        using var input = new BrotliStream(File.OpenRead(path), CompressionMode.Decompress);
        using var buffer = new MemoryStream();
        input.CopyTo(buffer);
        var archive = buffer.ToArray();

        const string Magic = "QUESTPDF-ARCHIVE";
        Encoding.ASCII.GetString(archive, 0, Magic.Length).ShouldBe(Magic, "QuestPDF's font archive format has changed");
        archive[Magic.Length].ShouldBe((byte)1, "QuestPDF's font archive version has changed");
        var position = Magic.Length + 1;
        var count = BinaryPrimitives.ReadInt32LittleEndian(archive.AsSpan(position));
        position += 4;

        var faces = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        for (var i = 0; i < count; i++)
        {
            int nameLength = archive[position++];
            var name = Encoding.UTF8.GetString(archive, position, nameLength);
            position += nameLength;
            var length = BinaryPrimitives.ReadInt32LittleEndian(archive.AsSpan(position));
            position += 4;
            faces[name] = archive[position..(position + length)];
            position += length;
        }

        return faces;
    }

    // The code points a TrueType font maps to a glyph, from its Unicode cmap subtables (formats 4 and 12).
    private static HashSet<int> CodePoints(byte[] font)
    {
        static int U16(byte[] b, int at) => BinaryPrimitives.ReadUInt16BigEndian(b.AsSpan(at));
        static short S16(byte[] b, int at) => BinaryPrimitives.ReadInt16BigEndian(b.AsSpan(at));
        static int U32(byte[] b, int at) => (int)BinaryPrimitives.ReadUInt32BigEndian(b.AsSpan(at));

        var cmap = Enumerable.Range(0, U16(font, 4)).Select(i => 12 + (i * 16))
            .Where(record => Encoding.ASCII.GetString(font, record, 4) == "cmap")
            .Select(record => U32(font, record + 8))
            .Single();

        var points = new HashSet<int>();
        for (var i = 0; i < U16(font, cmap + 2); i++)
        {
            var record = cmap + 4 + (i * 8);
            var platform = U16(font, record);
            if (platform is not (0 or 3))
            {
                continue; // Unicode and Windows subtables only
            }

            var table = cmap + U32(font, record + 4);
            switch (U16(font, table))
            {
                case 4:
                    var segments = U16(font, table + 6) / 2;
                    var ends = table + 14;
                    var starts = ends + (segments * 2) + 2;
                    var deltas = starts + (segments * 2);
                    var offsets = deltas + (segments * 2);
                    for (var s = 0; s < segments; s++)
                    {
                        int start = U16(font, starts + (s * 2)), end = U16(font, ends + (s * 2));
                        int delta = S16(font, deltas + (s * 2)), offset = U16(font, offsets + (s * 2));
                        for (var c = start; c <= end && c != 0xFFFF; c++)
                        {
                            var glyph = offset == 0
                                ? (c + delta) & 0xFFFF
                                : U16(font, offsets + (s * 2) + offset + ((c - start) * 2));
                            if (offset != 0 && glyph != 0)
                            {
                                glyph = (glyph + delta) & 0xFFFF;
                            }

                            if (glyph != 0)
                            {
                                points.Add(c);
                            }
                        }
                    }

                    break;
                case 12:
                    for (var g = 0; g < U32(font, table + 12); g++)
                    {
                        var group = table + 16 + (g * 12);
                        int start = U32(font, group), end = U32(font, group + 4), first = U32(font, group + 8);
                        for (var c = start; c <= end; c++)
                        {
                            if (first + (c - start) != 0)
                            {
                                points.Add(c);
                            }
                        }
                    }

                    break;
            }
        }

        return points;
    }

    private static List<(int Start, int End)> Ranges(IEnumerable<int> points)
    {
        var ranges = new List<(int Start, int End)>();
        foreach (var point in points.Order())
        {
            if (ranges.Count > 0 && ranges[^1].End == point - 1)
            {
                ranges[^1] = (ranges[^1].Start, point);
            }
            else
            {
                ranges.Add((point, point));
            }
        }

        return ranges;
    }

    private static string Format(List<(int Start, int End)> ranges) =>
        string.Join("\n", ranges.Chunk(6).Select(line =>
            "        " + string.Join(" ", line.Select(r => $"(0x{r.Start:X4}, 0x{r.End:X4}),"))));
}
