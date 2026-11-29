using System.Text.Json;
using LeaseBook.Web.Audit;
using Shouldly;

namespace LeaseBook.Tests.Web;

public sealed class AuditLogMoneyTests
{
    [Theory]
    [InlineData("""{"Amount":0}""", "0.00")]
    [InlineData("""{"IsZero":true,"Amount":0.00,"IsNegative":false,"IsPositive":false}""", "0.00")]
    [InlineData("""{"Amount":500,"IsZero":false,"IsNegative":false,"IsPositive":true}""", "500.00")]
    [InlineData("""{"Amount":-12.5,"IsZero":false,"IsNegative":true,"IsPositive":false}""", "-12.50")]
    public void The_audit_detail_displays_the_amount_with_two_decimal_places(string snapshotValue, string expected)
    {
        var changes = AuditLogReader.Diff(
            before: null,
            after: $$"""{"ReserveAmount":{{snapshotValue}}}""");

        var reserve = changes.ShouldHaveSingleItem();
        reserve.Field.ShouldBe("ReserveAmount");
        reserve.Before.ShouldBeNull();
        reserve.After.ShouldBe(expected);
    }

    [Theory]
    [InlineData("""{"Amount":500,"IsZero":false,"IsNegative":false,"IsPositive":true,"Currency":"USD"}""")]
    [InlineData("""{"Amount":500,"IsZero":true,"IsNegative":false,"IsPositive":true}""")]
    [InlineData("""{"Amount":500,"IsZero":false,"IsNegative":true,"IsPositive":true}""")]
    [InlineData("""{"Amount":500,"IsZero":false,"IsNegative":false,"IsPositive":false}""")]
    [InlineData("""{"Total":500,"IsZero":false,"IsNegative":false,"IsPositive":true}""")]
    [InlineData("""{"Amount":"500","IsZero":false,"IsNegative":false,"IsPositive":true}""")]
    [InlineData("""{"Amount":0.001,"IsZero":false,"IsNegative":false,"IsPositive":true}""")]
    [InlineData("""{"Amount":1e100,"IsZero":false,"IsNegative":false,"IsPositive":true}""")]
    public void The_audit_detail_preserves_other_objects(string snapshotValue)
    {
        var changes = AuditLogReader.Diff(before: null, after: $$"""{"Details":{{snapshotValue}}}""");

        changes.ShouldHaveSingleItem().After.ShouldBe(snapshotValue);
    }

    [Fact]
    public void The_audit_detail_preserves_text_and_withholds_protected_values()
    {
        const string moneyJson = """{"Amount":500,"IsZero":false,"IsNegative":false,"IsPositive":true}""";
        var snapshot = JsonSerializer.Serialize(new
        {
            Name = moneyJson,
            RawJson = moneyJson,
            DefaultMgmtFeeBps = 825,
        });

        var changes = AuditLogReader.Diff(before: null, after: snapshot);

        changes.Single(change => change.Field == "Name").After.ShouldBe(moneyJson);
        changes.Single(change => change.Field == "DefaultMgmtFeeBps").After.ShouldBe("825");
        var withheld = changes.Single(change => change.Field == "RawJson");
        withheld.Redacted.ShouldBeTrue();
        withheld.After.ShouldBe(AuditFieldRedaction.Marker);
    }
}
