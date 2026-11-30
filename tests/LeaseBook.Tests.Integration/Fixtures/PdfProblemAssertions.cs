using System.Net;
using System.Text.Json;
using Shouldly;

namespace LeaseBook.Tests.Integration.Fixtures;

internal static class PdfProblemAssertions
{
    public static async Task UnsupportedTextAsync(
        HttpResponseMessage response, string document, string sourceText, CancellationToken ct)
    {
        var body = await response.Content.ReadAsStringAsync(ct);
        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity, body);
        response.Content.Headers.ContentType!.MediaType.ShouldBe("application/problem+json");
        using var json = JsonDocument.Parse(body);
        var problem = json.RootElement;
        problem.GetProperty("code").GetString().ShouldBe("pdf_text_unsupported");
        problem.GetProperty("correlationId").GetString().ShouldNotBeNullOrWhiteSpace();
        var detail = problem.GetProperty("detail").GetString()!;
        detail.ShouldContain(document);
        detail.ShouldNotContain(sourceText);
        body.ShouldNotContain("Missing glyphs:");
        body.ShouldNotContain("DocumentDrawingException");
    }
}
