using LeaseBook.Modules.Directory.Features.BankAccounts;
using LeaseBook.Modules.Directory.Features.Settings;
using LeaseBook.Modules.Payments.Contracts;
using LeaseBook.Modules.Payments.Features.RefundChecks;
using LeaseBook.SharedKernel.Cqrs;
using LeaseBook.Web.Reporting;

namespace LeaseBook.Web.Payments;

/// <summary>Uses the same stock and PDF renderer for issuance verification and printing.</summary>
internal sealed class RefundCheckDocuments(ISender sender) : IRefundCheckPrintability
{
    public async Task VerifyAsync(RefundCheckView check, CancellationToken ct) =>
        _ = await RenderAsync(check, ct);

    public Task<byte[]> RenderAsync(RefundCheckView check, CancellationToken ct) =>
        RenderAsync(check.BankAccountId, ToDocument(check), ct);

    public async Task<byte[]> RenderAsync(Guid bankAccountId, RefundCheckDocument document, CancellationToken ct)
    {
        if (await sender.Query(new GetBankMicrPrint(bankAccountId), ct) is not { } micr)
        {
            var settings = await sender.Query(new GetCheckPrintSettings(bankAccountId), ct);
            return UnsupportedPdfTextException.Render(
                () => RefundCheckPdf.Render(document, settings.OffsetXPoints, settings.OffsetYPoints),
                "The refund check PDF contains text that the available fonts cannot print. Review the payee, mailing address, and memo.");
        }

        var org = await sender.Query(new GetOrgSettings(), ct);
        var bank = await sender.Query(new GetBankAccount(bankAccountId), ct);
        if (string.IsNullOrWhiteSpace(org.LegalName) || string.IsNullOrWhiteSpace(bank?.Institution))
        {
            throw RefundCheckConflictException.BlankStockIncomplete();
        }

        // The full MICR values move directly from the bank print query to the renderer.
        static string Join(string separator, params string?[] parts) =>
            string.Join(separator, parts.Where(p => !string.IsNullOrWhiteSpace(p)));
        var address = new[] { org.Address, Join(" ", Join(", ", org.City, org.State), org.Zip), org.Phone }
            .Where(line => !string.IsNullOrWhiteSpace(line)).Select(line => line!).ToList();

        var stock = new BlankCheckStock(org.LegalName, address, bank.Institution, micr);
        return UnsupportedPdfTextException.Render(
            () => RefundCheckPdf.RenderBlank(document, stock),
            "The blank-stock refund check PDF contains text that the available fonts cannot print. " +
            "Review the check details, the organization's legal name and contact information, and the bank's institution name.");
    }

    private static RefundCheckDocument ToDocument(RefundCheckView check)
    {
        var address = new List<string> { check.PayeeName, check.AddressLine1 };
        if (!string.IsNullOrWhiteSpace(check.AddressLine2))
        {
            address.Add(check.AddressLine2);
        }

        address.Add($"{check.City}, {check.State} {check.PostalCode}");
        return new RefundCheckDocument(check.CheckNumber, check.IssueDate, check.PayeeName, check.Amount, address,
            check.Memo, check.Source == "deposit" ? "Security deposit refund" : "Prepaid credit refund");
    }
}
