using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using CsvHelper;
using LeaseBook.Tests.Common;
using LeaseBook.Tests.Integration.Fixtures;
using LeaseBook.Web.Auth;
using LeaseBook.Web.Reporting;
using LeaseBook.Web.Seeding;
using QuestPDF.Drawing.Exceptions;
using QuestPDF.Fluent;
using Shouldly;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;

namespace LeaseBook.Tests.Integration;

/// <summary>
/// WP-04 (M5): PDF + CSV output endpoints and renderers, exercised against the seeded host.
/// <list type="bullet">
/// <item>PDF: content assertion — basis label, owner name, ending-balance figure extracted via PdfPig (MIT).</item>
/// <item>CSV: round-trip parse — section subtotals + ending balance as decimal values.</item>
/// <item>Endpoints: correct Content-Type headers and file-name dispositions.</item>
/// </list>
/// </summary>
[Collection(nameof(DatabaseCollection))]
public sealed class StatementOutputTests(PostgresFixture fixture)
{
    [Fact]
    public void ReportTable_retains_declared_columns_when_result_is_empty()
    {
        var table = ReportTable.Project<TestReportRow>([],
            new ReportColumn<TestReportRow>("id", row => row.Id),
            new ReportColumn<TestReportRow>("amount", row => row.Amount));

        table.Columns.ShouldBe(["id", "amount"]);
        table.Rows.ShouldBeEmpty();
        table.CsvRows.ShouldBeEmpty();
    }

    [Fact]
    public void ReportTable_uses_one_definition_for_preview_and_csv_projection()
    {
        var id = Guid.Parse("018f0000-0000-7000-8000-000000000001");
        var table = ReportTable.Project(
            new[] { new TestReportRow(id, 12.50m) },
            new ReportColumn<TestReportRow>("id", row => row.Id),
            new ReportColumn<TestReportRow>("amount", row => row.Amount));

        table.Columns.ShouldBe(["id", "amount"]);
        var preview = table.Rows.ShouldHaveSingleItem().ShouldBeOfType<Dictionary<string, object?>>();
        preview["id"].ShouldBe(id);
        preview["amount"].ShouldBe(12.50m);
        table.CsvRows.ShouldHaveSingleItem().ShouldBe([id.ToString(), "12.50"]);
    }

    // ─── StatementPdf (unit-style, no HTTP) ────────────────────────────────────

    [Fact]
    public void StatementPdf_renders_valid_pdf_bytes_with_percent_pdf_header()
    {
        var view = BuildTestView();

        var bytes = StatementPdf.Render(view);

        bytes.ShouldNotBeEmpty();
        // PDF magic bytes
        bytes[0].ShouldBe((byte)'%');
        bytes[1].ShouldBe((byte)'P');
        bytes[2].ShouldBe((byte)'D');
        bytes[3].ShouldBe((byte)'F');
        // Sanity-floor: a minimal statement PDF should be at least 8 KB
        bytes.Length.ShouldBeGreaterThan(8_000, "rendered PDF is suspiciously small");
    }

    [Fact]
    public void StatementPdf_content_contains_basis_label_owner_name_and_ending_balance()
    {
        // Chosen path: PdfPig (MIT) text extraction for a genuine content assertion.
        // Rationale: PdfPig is a well-maintained MIT library already in the test-only dep list;
        // extracting rendered text is more reliable than embedding a doc-model assertion and
        // catches layout regressions (e.g. basis label accidentally omitted from a page).
        var view = BuildTestView();
        var bytes = StatementPdf.Render(view);

        // Extract all text from all pages via PdfPig
        var allText = ExtractPdfText(bytes);

        // Basis label: the PDF capitalises "cash" → "Cash"
        allText.ShouldContain("Cash");

        // Owner name
        allText.ShouldContain("Ridgeline Investments");

        // Ending balance — 22,640.30 formatted by the renderer (N2 invariant = "22,640.30")
        allText.ShouldContain("22,640.30");
    }

    [Fact]
    public void StatementPdf_content_contains_fiduciary_section()
    {
        var view = BuildTestView();
        var bytes = StatementPdf.Render(view);
        var allText = ExtractPdfText(bytes);

        allText.ShouldContain("Fiduciary");
    }

    // ─── Fiduciary marks: drawn, not typed (issue #396) ────────────────────────

    /// <summary>
    /// The marks must reach the page as vector geometry whose <b>shape</b> tracks pass/fail — the
    /// UX contract forbids conveying status by color alone, and the mark is the non-color channel.
    /// <para>
    /// Asserted as a delta rather than an absolute count, because the page draws other vectors
    /// (rules, borders) that would keep a naive "some geometry exists" assertion green even with
    /// every mark deleted. The tick is one subpath and the warning triangle is three, so each check
    /// that flips to failing adds exactly two across the three-check panel. A render that drew no
    /// mark, or that drew one shape and merely recolored it, moves these deltas to zero.
    /// </para>
    /// </summary>
    [Fact]
    public void Fiduciary_marks_are_drawn_geometry_whose_shape_tracks_pass_and_fail()
    {
        var allPassing = BuildTestView();
        var oneFailing = allPassing with
        {
            Fiduciary = allPassing.Fiduciary with { Balanced = false, Variance = 12.50m },
        };
        var allFailing = allPassing with
        {
            Fiduciary = allPassing.Fiduciary with
            {
                Balanced = false,
                Variance = 12.50m,
                PmIncomeExcluded = false,
                DepositsRecognizedOnApplication = false,
            },
        };

        var baseline = CountVectorSubpaths(StatementPdf.Render(allPassing));

        CountVectorSubpaths(StatementPdf.Render(oneFailing)).ShouldBe(baseline + 2,
            "one tick (1 subpath) became one warning triangle (3 subpaths)");
        CountVectorSubpaths(StatementPdf.Render(allFailing)).ShouldBe(baseline + 6,
            "all three ticks became warning triangles");
    }

    /// <summary>
    /// Proves the glyph guard can actually be red. <see cref="QuestPdfSetup"/> leaves
    /// <c>ThrowOnMissingTextGlyphs</c> on precisely so that text no deployed font can draw fails the
    /// render instead of printing a hole; a guard nobody has seen fail is a guard nobody can trust.
    /// </summary>
    [Fact]
    public void Text_no_deployed_font_can_draw_fails_the_render_rather_than_printing_a_hole()
    {
        // Neither Lato nor any bundled fallback covers the fixture, and system fonts are off, so no
        // fallback can rescue it. (U+2713, which this test used before #876, now renders: Noto Sans
        // CJK SC draws it.)
        var view = BuildTestView() with { OwnerName = $"Ridgeline {PdfGlyphFixture.Unsupported} Investments" };

        Should.Throw<Exception>(() => StatementPdf.Render(view))
            .Message.ShouldContain(PdfGlyphFixture.Unsupported);
    }

    [Fact]
    public void A_missing_font_family_stays_an_unexpected_drawing_failure()
    {
        QuestPdfSetup.Ensure();
        var document = Document.Create(container => container.Page(page =>
            page.Content().Text("LeaseBook PDF test").FontFamily("LeaseBook deliberately unavailable test font")));

        Should.Throw<DocumentDrawingException>(() => UnsupportedPdfTextException.Render(
            () => document.GeneratePdf(), "The owner statement contains unsupported text."))
            .Message.ShouldContain("uses font families that are not available");
    }

    [Fact]
    public void QuestPdf_settings_are_pinned_rather_than_inherited_from_the_library()
    {
        QuestPdfSetup.Ensure();

        // Fonts resolve identically in dev, CI and the chiseled runtime image.
        QuestPDF.Settings.UseSystemFonts.ShouldBeFalse();
        // No font file found beside the app is registered: only Lato and the embedded fallbacks (#876).
        QuestPDF.Settings.FontDiscoveryPath.ShouldBeNull();

        // A document with holes in it never ships.
        QuestPDF.Settings.ThrowOnMissingTextGlyphs.ShouldBeTrue();
        QuestPDF.Settings.ThrowOnMissingFontFamilies.ShouldBeTrue();

        // Layout-failure messages must not carry owner names, tenant names or money into logs.
        QuestPDF.Settings.EnableDetailedLayoutErrors.ShouldBeFalse();
    }

    // ─── StatementCsv (unit-style, no HTTP) ────────────────────────────────────

    [Fact]
    public void StatementCsv_roundtrip_contains_ending_balance_as_decimal_string()
    {
        var view = BuildTestView();
        var bytes = StatementCsv.Write(view);

        bytes.ShouldNotBeEmpty();
        var csv = Encoding.UTF8.GetString(bytes);

        // Round-trip parse: CsvHelper reads back what we wrote
        using var reader = new StringReader(csv);
        using var csvReader = CsvReader.Create(reader, new CsvReaderOptions { Separator = ',' });
        // The first Read() reads the header row.

        var allRows = new List<string[]>();
        while (csvReader.Read())
        {
            var row = new string[csvReader.FieldCount];
            for (var i = 0; i < csvReader.FieldCount; i++)
            {
                row[i] = csvReader.GetString(i);
            }

            allRows.Add(row);
        }

        // Ending-balance row: Section="ENDING", Amount="22640.30"
        var endingRow = allRows.FirstOrDefault(r => r.Length > 0 && r[0] == "ENDING");
        endingRow.ShouldNotBeNull("CSV must contain an ENDING row");
        // Amount is column index 4 (Section, Date, Description, Property, Amount)
        endingRow![4].ShouldBe("22640.30");
    }

    [Fact]
    public void StatementCsv_roundtrip_contains_section_subtotals()
    {
        var view = BuildTestView();
        var bytes = StatementCsv.Write(view);
        var csv = Encoding.UTF8.GetString(bytes);

        // The CSV must contain sections
        csv.ShouldContain("Income");

        // Parse and check that subtotal rows exist
        using var reader = new StringReader(csv);
        using var csvReader = CsvReader.Create(reader, new CsvReaderOptions { Separator = ',' });

        var subtotalRows = new List<string[]>();
        while (csvReader.Read())
        {
            // Subtotal rows have "Subtotal —" in Description column (index 2)
            var desc = csvReader.GetString(2);
            if (desc.StartsWith("Subtotal", StringComparison.OrdinalIgnoreCase))
            {
                subtotalRows.Add(
                [
                    csvReader.GetString(0), // Section
                    csvReader.GetString(2), // Description
                    csvReader.GetString(4), // Amount
                ]);
            }
        }

        subtotalRows.ShouldNotBeEmpty();

        // All subtotal amounts must parse as decimal (not float)
        foreach (var row in subtotalRows)
        {
            decimal.TryParse(row[2], NumberStyles.Number, CultureInfo.InvariantCulture, out var parsed)
                .ShouldBeTrue($"subtotal amount '{row[2]}' for section '{row[0]}' must be a valid decimal");
        }
    }

    [Fact]
    public void StatementCsv_no_float_values_in_output()
    {
        // Numbers as decimal strings — verify no scientific notation or float artifacts
        var view = BuildTestView();
        var csv = Encoding.UTF8.GetString(StatementCsv.Write(view));

        csv.ShouldNotContain("E+");
        csv.ShouldNotContain("e+");
    }

    // ─── HTTP endpoint tests (over the seeded host) ───────────────────────────

    [Fact]
    public async Task Statement_pdf_endpoint_returns_pdf_bytes_with_correct_content_type()
    {
        var ct = TestContext.Current.CancellationToken;
        await DemoSeeder.SeedAsync(fixture.Api.Services, ct);
        var client = await DemoClientAsync(ct);

        var url = $"/api/statements/{DemoIds.O5}/pdf?year=2026&month=5&basis=cash";
        var response = await client.GetAsync(url, ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK,
            "PDF endpoint should return 200: " + await response.Content.ReadAsStringAsync(ct));
        response.Content.Headers.ContentType?.MediaType.ShouldBe("application/pdf");

        var bytes = await response.Content.ReadAsByteArrayAsync(ct);
        bytes.Length.ShouldBeGreaterThan(8_000);
        bytes[0].ShouldBe((byte)'%');
        bytes[1].ShouldBe((byte)'P');
        bytes[2].ShouldBe((byte)'D');
        bytes[3].ShouldBe((byte)'F');

        // Content assertion via PdfPig: must contain basis + owner name + ending balance
        var text = ExtractPdfText(bytes);
        text.ShouldContain("Cash");
        text.ShouldContain("Ridgeline Investments");
        text.ShouldContain("22,640.30");
    }

    [Fact]
    public async Task Statement_csv_endpoint_returns_csv_with_correct_content_type_and_ending_balance()
    {
        var ct = TestContext.Current.CancellationToken;
        await DemoSeeder.SeedAsync(fixture.Api.Services, ct);
        var client = await DemoClientAsync(ct);

        var url = $"/api/statements/{DemoIds.O5}/csv?year=2026&month=5&basis=cash";
        var response = await client.GetAsync(url, ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK,
            "CSV endpoint should return 200: " + await response.Content.ReadAsStringAsync(ct));
        response.Content.Headers.ContentType?.MediaType.ShouldBe("text/csv");

        var csv = await response.Content.ReadAsStringAsync(ct);
        csv.ShouldContain("22640.30");
        csv.ShouldContain("Ridgeline Investments");
        csv.ShouldContain("cash");
    }

    [Fact]
    public async Task Report_csv_endpoint_returns_csv_for_owner_bal_report()
    {
        var ct = TestContext.Current.CancellationToken;
        await DemoSeeder.SeedAsync(fixture.Api.Services, ct);
        var client = await DemoClientAsync(ct);

        var response = await client.GetAsync("/api/reports/owner-bal/csv", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK,
            "Report CSV endpoint should return 200: " + await response.Content.ReadAsStringAsync(ct));
        response.Content.Headers.ContentType?.MediaType.ShouldBe("text/csv");

        var csv = await response.Content.ReadAsStringAsync(ct);
        csv.ShouldNotBeNullOrWhiteSpace();
        // Identity header row must contain the report name
        csv.ShouldContain("All owner ending balances");
    }

    [Fact]
    public async Task Report_csv_records_only_filters_the_server_applied()
    {
        var ct = TestContext.Current.CancellationToken;
        await DemoSeeder.SeedAsync(fixture.Api.Services, ct);
        var client = await DemoClientAsync(ct);

        var response = await client.GetAsync(
            "/api/reports/owner-bal/csv?year=2024&month=2&basis=accrual", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var csv = await response.Content.ReadAsStringAsync(ct);
        csv.ShouldContain("basis,accrual");
        csv.ShouldNotContain("year,2024");
        csv.ShouldNotContain("month,2");
        response.Content.Headers.ContentDisposition?.FileNameStar.ShouldBe("owner-bal.csv");
    }

    [Fact]
    public async Task Report_csv_records_resolved_period_and_names_file_from_it()
    {
        var ct = TestContext.Current.CancellationToken;
        await DemoSeeder.SeedAsync(fixture.Api.Services, ct);
        var client = await DemoClientAsync(ct);

        var response = await client.GetAsync("/api/reports/mgmt-fee/csv?year=2026&month=5", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var csv = await response.Content.ReadAsStringAsync(ct);
        csv.ShouldContain("year,2026");
        csv.ShouldContain("month,5");
        response.Content.Headers.ContentDisposition?.FileNameStar.ShouldBe("mgmt-fee-2026-05.csv");
    }

    /// <summary>
    /// Finding 1 regression guard: the CSV endpoint must include actual DATA rows, not just the
    /// descriptor header. Before the fix, <c>ProjectToStringTable</c> called
    /// <c>OfType&lt;JsonElement&gt;()</c> on in-process <c>Dictionary&lt;string,object?&gt;</c> rows,
    /// returning zero matches — so the CSV contained only the descriptor header line.
    /// This test asserts a concrete data cell (O5's operating balance) is present.
    /// </summary>
    [Fact]
    public async Task Report_csv_endpoint_contains_data_rows_not_just_header()
    {
        var ct = TestContext.Current.CancellationToken;
        await DemoSeeder.SeedAsync(fixture.Api.Services, ct);
        var client = await DemoClientAsync(ct);

        var response = await client.GetAsync("/api/reports/owner-bal/csv", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK,
            "Report CSV endpoint should return 200: " + await response.Content.ReadAsStringAsync(ct));

        var csv = await response.Content.ReadAsStringAsync(ct);

        // Must have at least one data row beyond the descriptor header.
        using var reader = new StringReader(csv);

        // Skip lines until we hit the column header row (contains "ownerId").
        string? line;
        var headerFound = false;
        while ((line = await reader.ReadLineAsync(ct)) != null)
        {
            if (line.Contains("ownerId", StringComparison.OrdinalIgnoreCase))
            {
                headerFound = true;
                break;
            }
        }

        headerFound.ShouldBeTrue("CSV must contain a column header row with 'ownerId'");

        // The remaining content must have at least one data row (an owner-balance record).
        var remainder = await reader.ReadToEndAsync(ct);
        remainder.Trim().ShouldNotBeNullOrWhiteSpace(
            "CSV must contain at least one data row after the column header — " +
            "empty means ProjectToStringTable returned no rows (the Finding 1 bug)");

        // The data must be decimal values, not empty cells.
        // The owner-bal report produces columns: ownerId, operating, deposits, total.
        // Each data row's 'operating', 'deposits', and 'total' cells must be numeric strings.
        var dataLines = remainder.Split('\n', StringSplitOptions.RemoveEmptyEntries);
        dataLines.Length.ShouldBeGreaterThan(0, "must have at least one data row");

        // The first data line must have 4 comma-separated fields (ownerId, operating, deposits, total).
        var firstDataLine = dataLines[0].Trim();
        var fields = firstDataLine.Split(',');
        fields.Length.ShouldBe(4, $"expected 4 columns in data row, got: '{firstDataLine}'");

        // Fields 1–3 (operating, deposits, total) must parse as decimal.
        for (var i = 1; i <= 3; i++)
        {
            decimal.TryParse(fields[i].Trim('"'), NumberStyles.Number, CultureInfo.InvariantCulture, out _)
                .ShouldBeTrue($"data column {i} value '{fields[i]}' must be a valid decimal — float or empty means the bug regressed");
        }
    }

    [Fact]
    public async Task Report_csv_endpoint_returns_404_for_unknown_report()
    {
        var ct = TestContext.Current.CancellationToken;
        await DemoSeeder.SeedAsync(fixture.Api.Services, ct);
        var client = await DemoClientAsync(ct);

        var response = await client.GetAsync("/api/reports/nonexistent/csv", ct);
        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>
    /// Finding 1 fix: a mixed-case id (e.g. "Owner-Bal") must NOT produce a 500.
    /// The CSV endpoint uses <c>ReportCatalog.Find</c> (OrdinalIgnoreCase) so it should return
    /// the same 200 response as the canonical lower-case id "owner-bal".
    /// </summary>
    [Fact]
    public async Task Report_csv_endpoint_mixed_case_id_returns_200_not_500()
    {
        var ct = TestContext.Current.CancellationToken;
        await DemoSeeder.SeedAsync(fixture.Api.Services, ct);
        var client = await DemoClientAsync(ct);

        // "Owner-Bal" is a mixed-case form of the canonical "owner-bal" report id.
        var response = await client.GetAsync("/api/reports/Owner-Bal/csv", ct);

        // After the Finding-1 fix, Find() is used (OrdinalIgnoreCase) so this is the same report.
        // It must be 200 (with CSV) or a clean 404 — never an unhandled 500.
        ((int)response.StatusCode).ShouldNotBe(500,
            "mixed-case report id must not cause an unhandled InvalidOperationException");

        // The catalog has "owner-bal" so the mixed-case lookup must succeed with 200.
        response.StatusCode.ShouldBe(HttpStatusCode.OK,
            "mixed-case 'Owner-Bal' should resolve via OrdinalIgnoreCase to the owner-bal report");
        response.Content.Headers.ContentType?.MediaType.ShouldBe("text/csv");
    }

    // ─── Disbursement render tests (Finding 2) ────────────────────────────────

    /// <summary>
    /// Finding 2 fix: the disbursement row must appear exactly once in the PDF text
    /// (rendered as its own dim line, NOT inside the generic sections loop).
    /// </summary>
    [Fact]
    public void StatementPdf_disbursement_row_appears_exactly_once_when_disbursement_section_present()
    {
        var view = BuildTestViewWithDisbursement();
        var bytes = StatementPdf.Render(view);
        var allText = ExtractPdfText(bytes);

        // "Owner disbursement" must appear in the PDF text (the dim row label)
        // PdfPig may split words; check lowercase text for presence
        allText.ToLowerInvariant().ShouldContain("disbursement");

        // Count occurrences of the disbursement amount — must appear exactly once
        // (amount is "2,500.00" for the test view)
        var occurrences = CountOccurrences(allText, "2,500.00");
        occurrences.ShouldBe(1, "disbursement amount must appear exactly once — not zero (missing) and not two (double-rendered)");
    }

    [Fact]
    public void StatementPdf_disbursement_section_not_double_rendered()
    {
        // The disbursement section must be excluded from the generic sections loop and rendered
        // exactly once as the dim row. Verify by asserting the subtotal amount appears only once.
        // (If the generic loop also rendered it, the amount would appear twice.)
        var view = BuildTestViewWithDisbursement();
        var bytes = StatementPdf.Render(view);
        var allText = ExtractPdfText(bytes);

        // The disbursement subtotal "2,500.00" must appear exactly once in the rendered output.
        var occurrences = CountOccurrences(allText, "2,500.00");
        occurrences.ShouldBe(1, "disbursement amount must appear exactly once — double-render would give 2");
    }

    [Fact]
    public async Task Statement_pdf_endpoint_requires_auth()
    {
        var ct = TestContext.Current.CancellationToken;
        var anonClient = fixture.Api.CreateClient();
        var response = await anonClient.GetAsync($"/api/statements/{DemoIds.O5}/pdf", ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Statement_csv_endpoint_requires_auth()
    {
        var ct = TestContext.Current.CancellationToken;
        var anonClient = fixture.Api.CreateClient();
        var response = await anonClient.GetAsync($"/api/statements/{DemoIds.O5}/csv", ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    // ─── Carry-forward render tests (ADR-045) ──────────────────────────────────

    [Fact]
    public void StatementPdf_renders_the_carry_forward_chain_with_both_dates()
    {
        var text = ExtractPdfText(StatementPdf.Render(BuildTestViewWithCarryForward(unitemized: 0m)));

        text.ShouldContain("as issued for April 2026");
        text.ShouldContain("20,465.30", Case.Sensitive, "the ending balance the owner was given");
        text.ShouldContain("PRIOR-PERIOD ADJUSTMENTS");
        text.ShouldContain("Apr 14, 2026");          // the date the entry is booked to
        text.ShouldContain("Posted May 9, 2026");    // when it was actually posted
        text.ShouldContain("-120.00");
        text.ShouldContain("Adjusted beginning balance");
        text.ShouldNotContain("Unitemized");
    }

    [Fact]
    public void StatementPdf_labels_an_unitemized_remainder_rather_than_hiding_it()
    {
        var text = ExtractPdfText(StatementPdf.Render(BuildTestViewWithCarryForward(unitemized: -5.00m)));

        text.ShouldContain("Unitemized adjustments");
        text.ShouldContain("-5.00");
    }

    [Fact]
    public void StatementPdf_without_carry_forward_keeps_the_plain_beginning_row()
    {
        var text = ExtractPdfText(StatementPdf.Render(BuildTestView()));

        text.ShouldContain("Beginning balance");
        text.ShouldNotContain("PRIOR-PERIOD");
        text.ShouldNotContain("Adjusted beginning");
    }

    [Fact]
    public void StatementCsv_writes_the_carry_forward_chain_as_rows_that_sum()
    {
        var rows = ParseCsvRows(StatementCsv.Write(BuildTestViewWithCarryForward(unitemized: 0m)));

        var issued = rows.Single(r => r[2].StartsWith("Beginning balance, as issued for 2026-04", StringComparison.Ordinal));
        issued[4].ShouldBe("20465.30");

        var line = rows.Single(r => r[0] == "Prior-period adjustments" && r[1] == "2026-04-14");
        line[2].ShouldBe("Repair invoice — Unit 3 (posted 2026-05-09)");
        line[4].ShouldBe("-120.00");

        rows.Single(r => r[2] == "Subtotal — Prior-period adjustments")[4].ShouldBe("-120.00");
        rows.Single(r => r[2] == "Adjusted beginning balance")[4].ShouldBe("20345.30");
        rows.ShouldNotContain(r => r[2] == "Beginning balance", "the plain label is replaced, not duplicated");
    }

    // ─── helpers ──────────────────────────────────────────────────────────────

    /// <summary>
    /// <see cref="BuildTestView"/> opened from an April statement that presented 20,465.30, with one
    /// April-dated entry (−120.00) posted after it was issued. 20,465.30 − 120.00 − <paramref name="unitemized"/>
    /// is not what the view claims when <paramref name="unitemized"/> is non-zero; the renderer does no
    /// arithmetic, so the fixture only has to be internally labelled, not balanced.
    /// </summary>
    private static StatementView BuildTestViewWithCarryForward(decimal unitemized) =>
        BuildTestView() with
        {
            CarryForward = new CarryForwardView(
                IssuedYear: 2026,
                IssuedMonth: 4,
                IssuedAt: new DateTime(2026, 5, 2, 14, 0, 0, DateTimeKind.Utc),
                IssuedEnding: 20_465.30m,
                Lines:
                [
                    new CarryForwardLineView(Guid.NewGuid(), new DateOnly(2026, 4, 14),
                        new DateTime(2026, 5, 9, 16, 30, 0, DateTimeKind.Utc), "VendorPaid",
                        "Repair invoice — Unit 3", "204 Elm St", -120.00m),
                ],
                Unitemized: unitemized,
                Total: -120.00m + unitemized),
        };

    private static List<string[]> ParseCsvRows(byte[] bytes)
    {
        using var reader = new StringReader(Encoding.UTF8.GetString(bytes));
        using var csvReader = CsvReader.Create(reader, new CsvReaderOptions { Separator = ',' });

        var rows = new List<string[]>();
        while (csvReader.Read())
        {
            var row = new string[csvReader.FieldCount];
            for (var i = 0; i < csvReader.FieldCount; i++)
            {
                row[i] = csvReader.GetString(i);
            }

            if (row.Length >= 5)
            {
                rows.Add(row);
            }
        }

        return rows;
    }

    /// <summary>
    /// Builds a representative <see cref="StatementView"/> for O5 May 2026 without going through
    /// the database. Uses the golden figures (ending = 22,640.30) to validate the renderer.
    /// Arithmetic: 20,345.30 + 2,900.00 − 605.00 = 22,640.30 ✓
    /// </summary>
    internal static StatementView BuildTestView()
    {
        var branding = new LeaseBook.Modules.Reporting.Contracts.PmBrandingRow(
            CompanyName: "Harbour Front PM",
            LogoBlobRef: null,
            ParenthesizedNegatives: false);

        var incomeLines = new List<StatementLineView>
        {
            new(Guid.NewGuid(), new DateOnly(2026, 5, 1), "RentCharged", null,
                "May rent — 204 Elm St", "204 Elm St", 1_950.00m),
            new(Guid.NewGuid(), new DateOnly(2026, 5, 15), "DepositApplied", null,
                "Applied deposit — Okonkwo", "204 Elm St", 950.00m),
        };

        var expenseLines = new List<StatementLineView>
        {
            new(Guid.NewGuid(), new DateOnly(2026, 5, 10), "MaintenancePaid", null,
                "HVAC repair", "204 Elm St", -605.00m),
        };

        var sections = new List<StatementSectionView>
        {
            new("income", "Income — rent collected", incomeLines, 2_900.00m),
            new("expenses", "Operating expenses", expenseLines, -605.00m),
        };

        var fiduciary = new FiduciaryPanel(
            Balanced: true,
            Variance: 0m,
            PmIncomeExcluded: true,
            DepositsRecognizedOnApplication: true,
            LatestReconciledBank: null);

        return new StatementView(
            OwnerId: DemoIds.O5,
            OwnerName: "Ridgeline Investments",
            PropertyId: null,
            PropertyAddress: "204 Elm St, Chapel Hill, NC",
            Basis: "cash",
            Year: 2026,
            Month: 5,
            Beginning: 20_345.30m,
            CarryForward: null,
            Sections: sections,
            Ending: 22_640.30m,
            Fiduciary: fiduciary,
            Branding: branding,
            AsOf: new DateTime(2026, 6, 1, 12, 0, 0, DateTimeKind.Utc));
    }

    /// <summary>
    /// Builds a <see cref="StatementView"/> that includes a Disbursement section (2,500.00)
    /// alongside an Income section, so disbursement-render tests can verify exactly-once rendering.
    /// Arithmetic: 20,345.30 + 2,900.00 − 2,500.00 = 20,745.30.
    /// </summary>
    private static StatementView BuildTestViewWithDisbursement()
    {
        var branding = new LeaseBook.Modules.Reporting.Contracts.PmBrandingRow(
            CompanyName: "Harbour Front PM",
            LogoBlobRef: null,
            ParenthesizedNegatives: false);

        var incomeLines = new List<StatementLineView>
        {
            new(Guid.NewGuid(), new DateOnly(2026, 5, 1), "RentCharged", null,
                "May rent — 204 Elm St", "204 Elm St", 2_900.00m),
        };

        var disbursementLines = new List<StatementLineView>
        {
            new(Guid.NewGuid(), new DateOnly(2026, 5, 20), "OwnerDisbursed", null,
                "Owner disbursement — wire", null, -2_500.00m),
        };

        var sections = new List<StatementSectionView>
        {
            new("income", "Income — rent collected", incomeLines, 2_900.00m),
            // Key must match StatementSectionKey.Disbursement.ToString() = "Disbursement"
            new("Disbursement", "Owner disbursement", disbursementLines, -2_500.00m),
        };

        var fiduciary = new FiduciaryPanel(
            Balanced: true,
            Variance: 0m,
            PmIncomeExcluded: true,
            DepositsRecognizedOnApplication: true,
            LatestReconciledBank: null);

        return new StatementView(
            OwnerId: DemoIds.O5,
            OwnerName: "Ridgeline Investments",
            PropertyId: null,
            PropertyAddress: "204 Elm St, Chapel Hill, NC",
            Basis: "cash",
            Year: 2026,
            Month: 5,
            Beginning: 20_345.30m,
            CarryForward: null,
            Sections: sections,
            Ending: 20_745.30m,
            Fiduciary: fiduciary,
            Branding: branding,
            AsOf: new DateTime(2026, 6, 1, 12, 0, 0, DateTimeKind.Utc));
    }

    /// <summary>
    /// Extracts and concatenates all text from all pages of a PDF using PdfPig (MIT).
    /// Returns a single string suitable for substring assertions.
    /// </summary>
    private static string ExtractPdfText(byte[] pdfBytes)
    {
        using var document = PdfDocument.Open(pdfBytes);
        var sb = new StringBuilder();
        foreach (Page page in document.GetPages())
        {
            foreach (Word word in page.GetWords())
            {
                sb.Append(word.Text);
                sb.Append(' ');
            }
        }

        return sb.ToString();
    }

    /// <summary>
    /// Counts vector subpaths across every page. Text is not counted — only drawn geometry — which
    /// is what lets this tell "the mark was drawn" apart from "the mark was typed and dropped".
    /// </summary>
    private static int CountVectorSubpaths(byte[] pdfBytes)
    {
        using var document = PdfDocument.Open(pdfBytes);
        return document.GetPages()
            .SelectMany(page => page.Paths)
            .Sum(path => path.Count);
    }

    /// <summary>Counts non-overlapping occurrences of <paramref name="needle"/> in <paramref name="haystack"/>.</summary>
    private static int CountOccurrences(string haystack, string needle)
    {
        if (string.IsNullOrEmpty(needle)) return 0;
        int count = 0, idx = 0;
        while ((idx = haystack.IndexOf(needle, idx, StringComparison.Ordinal)) >= 0)
        {
            count++;
            idx += needle.Length;
        }

        return count;
    }

    private async Task<HttpClient> DemoClientAsync(CancellationToken ct)
    {
        var client = fixture.Api.CreateClient();
        await client.PrimeCsrfAsync(ct);
        var login = await client.PostAsJsonAsync("/api/auth/login",
            new LoginRequest(DemoSeeder.AdminEmail, DemoSeeder.AdminPassword), ct);
        login.StatusCode.ShouldBe(HttpStatusCode.OK);
        await client.PrimeCsrfAsync(ct);
        return client;
    }
}

file sealed record TestReportRow(Guid Id, decimal Amount);
