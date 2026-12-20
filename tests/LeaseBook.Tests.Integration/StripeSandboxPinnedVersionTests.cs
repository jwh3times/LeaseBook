using System.Text.Json.Nodes;
using LeaseBook.Modules.Payments.Processing;
using LeaseBook.Web.Payments;
using Shouldly;

namespace LeaseBook.Tests.Integration;

// The recording at the API version the adapter is pinned to (ADR-054). The rest of the suite replays
// the three earlier runs, so these read this run's payloads through the same adapter: every event, and
// a payout against the same payout as the earlier recording read it.
public sealed partial class StripeSandboxProcessorTests
{
    private const string PinnedRun = StripeReplay.PinnedVersionRun;
    private const string PinnedGeneration = "c16e6a1f-6c10-40f8-8238-14f3e2d349a3";

    [Fact]
    public async Task Every_delivery_at_the_pinned_version_is_read_as_the_earlier_recordings_were()
    {
        var h = new Adapter(("Payments:Fixtures:0:Generation", PinnedGeneration));
        h.Stripe.Answer = sent => sent.Path switch
        {
            "/v1/payment_intents/pi_synthetic000006" => (200, StripeReplay.RecordedBody("051-ach-dispute-final.json", PinnedRun).ToJsonString()),
            "/v1/charges/py_synthetic000003" => StripeReplay.Recorded("052-ach-dispute-charge.json", PinnedRun),
            "/v1/payment_intents/pi_synthetic000007" => (200, StripeReplay.RecordedBody("055-card-dispute-create.json", PinnedRun).ToJsonString()),
            "/v1/charges/ch_synthetic000004" => StripeReplay.Recorded("060-card-dispute-charge.json", PinnedRun),
            _ => throw new InvalidOperationException("Unexpected request " + sent.Path),
        };

        var deliveries = StripeReplay.Deliveries(PinnedRun);
        deliveries.Count.ShouldBe(61);
        var kinds = new List<string>();
        foreach (var (name, recorded) in deliveries)
        {
            ((string)recorded["api_version"]!).ShouldBe("2026-12-16.endive", name);
            var result = await Read(h, recorded);
            var type = (string)recorded["type"]!;
            var ours = type is "payment_intent.succeeded" or "payment_intent.processing" or "payment_intent.payment_failed"
                or "charge.refunded" or "charge.dispute.created" or "charge.dispute.funds_withdrawn" or "charge.dispute.closed";
            if (!ours)
            {
                result.ShouldBe(ProcessorRead<ProcessorObservation>.NotOurs, name + " " + type);
                continue;
            }
            var read = result.Value.ShouldNotBeNull(name + " " + type);
            (read.EventId, read.Account, read.Mode, read.Generation).ShouldBe(((string)recorded["id"]!, RecordedAccount, PaymentModes.StripeSandbox, h.Binding.Generation), name);
            read.Currency.ShouldBe("USD", name);
            kinds.Add(read.Kind);
        }

        // Three ACH events of a return, two card events of a dispute, a refund in full and one in part.
        kinds.GroupBy(x => x).ToDictionary(x => x.Key, x => x.Count()).ShouldBe(new Dictionary<string, int>
        {
            ["Succeeded"] = 7,
            ["Processing"] = 3,
            ["Failed"] = 2,
            ["Return"] = 3,
            ["Dispute"] = 2,
            ["Refund"] = 2,
        }, ignoreOrder: true);
        ShouldCarryOnlyIds(h.Stripe.Requests, h.Binding.Account);
    }

    private const string NovemberRun = "2026-11-27T01-18-23-589Z";
    private const string NovemberGeneration = "e419a059-54d8-48f3-8dad-dbb21c485f3d";

    // The payout of 2026-11-09 is the one whose lines both runs recorded. The 2026-12-04
    // payout has exactly the same amounts, so check the date and the refund references too.
    [Fact]
    public async Task A_payout_read_at_the_pinned_version_comes_to_the_same_lines_as_the_earlier_recording()
    {
        var earlier = new Adapter(("Payments:Fixtures:0:Generation", NovemberGeneration));
        earlier.Stripe.Answer = sent => sent.Path == Lines
            ? StripeReplay.Recorded("092-payout-lines.json", NovemberRun)
            : throw new InvalidOperationException("Unexpected request " + sent.Path);
        var earlierPaid = RecordedPaid(NovemberRun, "096-payout-events.json");
        var then = (await ReadPayout(earlier, earlierPaid)).Value.ShouldNotBeNull();

        var h = new Adapter(("Payments:Fixtures:0:Generation", PinnedGeneration));
        h.Stripe.Answer = sent => sent.Path == Lines
            ? StripeReplay.Recorded("098-payout-lines.json", PinnedRun)
            : throw new InvalidOperationException("Unexpected request " + sent.Path);
        var paid = ListedPaid(PinnedRun, "099-payout-events.json", "093-payouts.json");
        paid["data"]!["object"]!["created"]!.GetValue<long>().ShouldBe(earlierPaid["data"]!["object"]!["created"]!.GetValue<long>());
        var now = (await ReadPayout(h, paid)).Value.ShouldNotBeNull();

        AssertSamePayout(then, now, h, 831.70m);
        now.Items.Count.ShouldBe(6);
        now.Items.Where(x => x.Kind == "Refund").ShouldBe(
        [
            new("txn_synthetic000034", "Refund", "pi_synthetic000018", -50.00m, 0m, -50.00m, "USD"),
            new("txn_synthetic000035", "Refund", "pi_synthetic000019", -200.00m, 0m, -200.00m, "USD"),
        ]);
    }

    // Keep the October comparison: this older payout also carries a card dispute.
    private const string OctoberRun = "2026-10-31T01-15-52-187Z";
    private const string OctoberGeneration = "07a8a0f1-7d1b-4fca-9e50-43ff46d94ee5";

    [Fact]
    public async Task The_October_payout_with_a_dispute_has_the_same_lines_in_both_recordings()
    {
        var earlier = new Adapter(("Payments:Fixtures:0:Generation", OctoberGeneration));
        earlier.Stripe.Answer = sent => sent.Path switch
        {
            Lines => StripeReplay.Recorded("095-payout-lines.json", OctoberRun),
            "/v1/charges/ch_synthetic000009" => CardCharge("ch_synthetic000009", "pi_synthetic000012", OctoberRun),
            _ => throw new InvalidOperationException("Unexpected request " + sent.Path),
        };
        var earlierPaid = RecordedPaid(OctoberRun, "099-payout-events.json");
        var then = (await ReadPayout(earlier, earlierPaid)).Value.ShouldNotBeNull();

        var h = OctoberPayout();
        var now = (await ReadPayout(h, ListedPaid(NovemberRun, "096-payout-events.json", "091-payouts.json"))).Value.ShouldNotBeNull();

        AssertSamePayout(then, now, h, 665.16m);
    }

    private static void AssertSamePayout(ProcessorPayout then, ProcessorPayout now, Adapter h, decimal amount)
    {
        (then.PayoutId, then.Amount, then.State).ShouldBe(("po_synthetic000001", amount, "Paid"));
        (now.PayoutId, now.Amount, now.State, now.Generation).ShouldBe(("po_synthetic000003", amount, "Paid", h.Binding.Generation));
        now.Items.Select(x => (x.Kind, x.Gross, x.Fee, x.Net, x.Currency)).ShouldBe(then.Items.Select(x => (x.Kind, x.Gross, x.Fee, x.Net, x.Currency)));
        now.Items.Sum(x => x.Net).ShouldBe(now.Amount);
        ShouldCarryOnlyPayoutIds(h.Stripe.Requests, h.Binding.Account, "po_synthetic000003");
    }

    // An adapter answering for the November run's payout of 2026-10-16: its lines, and the one charge a
    // line names that the adapter reads, the card payment the dispute line took back.
    private static Adapter OctoberPayout()
    {
        var h = new Adapter(("Payments:Fixtures:0:Generation", NovemberGeneration));
        h.Stripe.Answer = sent => sent.Path switch
        {
            Lines => StripeReplay.Recorded("095-payout-lines.json", NovemberRun),
            "/v1/charges/ch_synthetic000014" => CardCharge("ch_synthetic000014", "pi_synthetic000020"),
            _ => throw new InvalidOperationException("Unexpected request " + sent.Path),
        };
        return h;
    }

    private static JsonObject RecordedPaid(string run, string events) =>
        (JsonObject)StripeReplay.RecordedBody(events, run)["data"]!.AsArray()
            .Single(x => (string)x!["type"]! == "payout.paid" && (string)x["data"]!["object"]!["id"]! == "po_synthetic000001")!.DeepClone();

    // A payout.paid event for the third payout listed. Stripe lists events for 30 days, so the
    // run could not fetch the events of a payout older than that. The envelope is one of the run's own
    // payout.paid events and the payout is the run's own listing of it; in every recorded run an event's
    // payout and the listing of the same payout agree field for field.
    private static JsonObject ListedPaid(string run, string events, string listing)
    {
        var paid = (JsonObject)StripeReplay.RecordedBody(events, run)["data"]!.AsArray()
            .First(x => (string)x!["type"]! == "payout.paid")!.DeepClone();
        paid["data"]!["object"] = StripeReplay.RecordedBody(listing, run)["data"]!.AsArray()
            .Single(x => (string)x!["id"]! == "po_synthetic000003")!.DeepClone();
        return paid;
    }

    // The first refunds recorded in a payout (2026-10-16), each with its own refund as the source.
    // Stored under a kind nothing posts.
    [Fact]
    public async Task The_refund_lines_stripe_recorded_in_a_payout_are_read_as_refunds_of_the_payments_they_name()
    {
        var h = OctoberPayout();

        var payout = (await ReadPayout(h, ListedPaid(NovemberRun, "096-payout-events.json", "091-payouts.json"))).Value.ShouldNotBeNull();

        (payout.PayoutId, payout.Amount, payout.State).ShouldBe(("po_synthetic000003", 665.16m, "Paid"));
        payout.Items.Where(x => x.Kind == "Refund").ShouldBe(
        [
            new("txn_synthetic000032", "Refund", "pi_synthetic000018", -10.00m, 0m, -10.00m, "USD"),
            new("txn_synthetic000036", "Refund", "pi_synthetic000022", -50.00m, 0m, -50.00m, "USD"),
            new("txn_synthetic000037", "Refund", "pi_synthetic000023", -200.00m, 0m, -200.00m, "USD"),
        ]);
        // A card dispute stays a dispute, and every other line is a payment. Nothing was left out.
        payout.Items.Single(x => x.Kind == "Dispute").ShouldBe(new("txn_synthetic000034", "Dispute", "pi_synthetic000020", -200.00m, 15.00m, -215.00m, "USD"));
        payout.Items.Count(x => x.Kind == "Payment").ShouldBe(9);
        payout.Items.Count.ShouldBe(13);
        payout.Items.Sum(x => x.Net).ShouldBe(payout.Amount);
    }

    // The card dispute's charge as the run recorded it, under the id and payment a line names.
    private static (int Status, string Body) CardCharge(string id, string payment, string run = NovemberRun)
    {
        var charge = StripeReplay.RecordedBody(run == NovemberRun ? "059-card-dispute-charge.json" : "060-card-dispute-charge.json", run);
        ((string)charge["payment_method_details"]!["type"]!).ShouldBe("card");
        charge["id"] = id;
        charge["payment_intent"] = payment;
        return (200, charge.ToJsonString());
    }
}
