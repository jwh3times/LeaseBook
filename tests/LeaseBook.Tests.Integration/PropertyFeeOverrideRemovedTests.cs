using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LeaseBook.Tests.Common;
using LeaseBook.Tests.Integration.Fixtures;
using LeaseBook.Web.Auth;
using Shouldly;

namespace LeaseBook.Tests.Integration;

/// <summary>
/// #785: a property once took a management-fee override (<c>mgmtFeeBps</c>) that no fee run read. The
/// disbursement run assesses fees on the owner's whole equity at the owner's default rate (ADR-018), so
/// an override was stored, shown back, and silently ignored. The field is gone until per-property fees
/// are built (#310); a client that still sends it is refused rather than having it dropped quietly
/// again, and the property read no longer carries it.
/// </summary>
[Collection(nameof(DatabaseCollection))]
public sealed class PropertyFeeOverrideRemovedTests(PostgresFixture fixture)
{
    private const string Properties = "/api/directory/properties";

    [Fact]
    public async Task Creating_a_property_with_a_fee_override_is_refused_and_creates_nothing()
    {
        var ct = TestContext.Current.CancellationToken;
        var (_, staff) = await AuthTestSupport.SignedInToNewOrgAsync(fixture, Roles.PMStaff, ct);
        using var client = staff;
        var ownerId = await CreateOwnerAsync(client, ct);

        var response = await client.PostAsJsonAsync(Properties, new
        {
            ownerId,
            address = "1 Override Way",
            city = (string?)null,
            state = (string?)null,
            zip = (string?)null,
            mgmtFeeBps = 1000,
        }, ct);

        await ShouldBeInvalidRequestAsync(response, ct);
        var list = await client.GetFromJsonAsync<JsonElement>($"{Properties}?q=Override", ct);
        list.GetProperty("items").GetArrayLength().ShouldBe(0, "a refused create stores nothing");
    }

    [Fact]
    public async Task Editing_a_property_with_a_fee_override_is_refused_and_the_read_has_no_override()
    {
        var ct = TestContext.Current.CancellationToken;
        var (_, staff) = await AuthTestSupport.SignedInToNewOrgAsync(fixture, Roles.PMStaff, ct);
        using var client = staff;
        var ownerId = await CreateOwnerAsync(client, ct);
        var created = await client.PostAsJsonAsync(Properties, new
        {
            ownerId,
            address = "2 Default Way",
            city = "Raleigh",
            state = "NC",
            zip = (string?)null,
        }, ct);
        created.StatusCode.ShouldBe(HttpStatusCode.OK, await created.Content.ReadAsStringAsync(ct));
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("id").GetGuid();

        var response = await client.PutAsJsonAsync($"{Properties}/{id}", new
        {
            id,
            address = "2 Renamed Way",
            city = "Raleigh",
            state = "NC",
            zip = (string?)null,
            mgmtFeeBps = 1000,
        }, ct);

        await ShouldBeInvalidRequestAsync(response, ct);
        var read = await client.GetFromJsonAsync<JsonElement>($"{Properties}/{id}", ct);
        read.GetProperty("address").GetString().ShouldBe("2 Default Way", "a refused edit changes nothing");
        read.TryGetProperty("mgmtFeeBps", out _).ShouldBeFalse("the property read offers no fee override");
    }

    private static async Task<Guid> CreateOwnerAsync(HttpClient client, CancellationToken ct)
    {
        var owner = await client.PostAsJsonAsync("/api/directory/owners", new
        {
            name = "Fee Override Owner",
            initials = "FO",
            contactEmail = (string?)null,
            contactPhone = (string?)null,
            defaultMgmtFeeBps = 800,
            reserveAmount = 200m,
        }, ct);
        owner.StatusCode.ShouldBe(HttpStatusCode.OK, await owner.Content.ReadAsStringAsync(ct));
        return (await owner.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("id").GetGuid();
    }

    private static async Task ShouldBeInvalidRequestAsync(HttpResponseMessage response, CancellationToken ct)
    {
        var text = await response.Content.ReadAsStringAsync(ct);
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest, text);
        using var problem = JsonDocument.Parse(text);
        problem.RootElement.GetProperty("code").GetString().ShouldBe("invalid_request", text);
    }
}
