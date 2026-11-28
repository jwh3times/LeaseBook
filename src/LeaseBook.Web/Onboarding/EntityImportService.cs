using System.Text.Json;
using LeaseBook.Migrator;
using LeaseBook.Migrator.Csv;
using LeaseBook.Migrator.Model;
using LeaseBook.Modules.Directory.Features.Leases;
using LeaseBook.Modules.Directory.Features.Owners;
using LeaseBook.Modules.Directory.Features.Properties;
using LeaseBook.Modules.Directory.Features.Tenants;
using LeaseBook.Modules.Directory.Features.Units;
using LeaseBook.SharedKernel.Cqrs;
using LeaseBook.SharedKernel.Tenancy;
using LeaseBook.Web.Observability;
using LeaseBook.Web.Onboarding.Persistence;
using Microsoft.EntityFrameworkCore;
// Alias avoids the UnitRow ambiguity (LeaseBook.Migrator.Model.UnitRow vs
// LeaseBook.Modules.Directory.Features.Units.UnitRow — both public).
using MigratorModel = LeaseBook.Migrator.Model;

namespace LeaseBook.Web.Onboarding;

/// <summary>
/// Per-outcome row counts for one import batch (S1: "nothing fails silently" — an already-posted
/// row is no longer folded into one undifferentiated success count). Ordinary entity and balance
/// imports report <see cref="Unchanged"/> = <see cref="Superseded"/> = 0; those two are filled by the
/// WP-7 supersede (corrected re-import) workflow (<c>BalanceImportService.SupersedeAsync</c>).
/// </summary>
public sealed record ImportOutcomeCounts(
    int Posted, int AlreadyPosted, int Unchanged, int Superseded, int Skipped, int Errors);

/// <summary>Result returned from a single entity import batch.</summary>
public sealed record ImportBatchResult(
    Guid BatchId,
    int RowCount,
    int ErrorCount,
    ImportOutcomeCounts Counts,
    IReadOnlyList<ImportBatchError> Errors);

/// <summary>A per-row error surfaced in the import batch result.</summary>
public sealed record ImportBatchError(int RowNumber, string Field, string Reason);

/// <summary>
/// Orchestrates entity import for one CSV upload (WP-3 Task 3.1). Parses the CSV via
/// the selected <see cref="AppFolioImportDefinition"/>, creates Directory rows via existing Directory
/// commands dispatched through <see cref="ISender"/>, stages one <see cref="ImportBatch"/> +
/// its <see cref="ImportRow"/>s, and records each row's external-id → LeaseBook id mapping in
/// <c>ImportRow.MappedJson</c>. Runs entirely within the ambient RLS transaction; one bad row
/// never fails the whole batch.
/// </summary>
public sealed class EntityImportService(
    DbContext db,
    ISender sender,
    IActorContext actor,
    ExternalIdResolver resolver,
    ILogger<EntityImportService> logger)
{
    private static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web);
    private static readonly IReadOnlyDictionary<AppFolioImportDefinition, EntityApplication> Applications =
        CreateApplications(
        [
            Apply(AppFolioImportCatalog.Owners,
                static (service, parsed, outcomes, ct) => service.ImportOwnersAsync(parsed, outcomes, ct)),
            Apply(AppFolioImportCatalog.Properties,
                static (service, parsed, outcomes, ct) => service.ImportPropertiesAsync(parsed, outcomes, ct)),
            Apply(AppFolioImportCatalog.Units,
                static (service, parsed, outcomes, ct) => service.ImportUnitsAsync(parsed, outcomes, ct)),
            Apply(AppFolioImportCatalog.TenantsLeases,
                static (service, parsed, outcomes, ct) => service.ImportTenantsLeasesAsync(parsed, outcomes, ct)),
        ]);

    public async Task<ImportBatchResult> ImportAsync(
        AppFolioImportDefinition definition,
        string filename,
        Stream csvStream,
        CancellationToken ct)
    {
        if (!Applications.TryGetValue(definition, out var application))
            throw new ArgumentOutOfRangeException(nameof(definition), definition, "Not an entity import definition.");

        var rowOutcomes = new List<RowOutcome>();
        await application.Run(this, csvStream, rowOutcomes, ct);

        var summary = ImportBatchSummary.From(rowOutcomes
            .Select(outcome => outcome.IsError ? ImportOutcomeKind.Error : ImportOutcomeKind.Posted)
            .ToList());
        var batchErrors = rowOutcomes
            .Where(r => r.IsError)
            .Select(r => new ImportBatchError(r.RowNumber, r.ErrorField!, r.ErrorReason!))
            .ToList();

        // Persist batch + rows in one SaveChanges (within the ambient RLS transaction).
        var batch = ImportBatch.Create(
            definition.PersistedName,
            definition.ProfileId,
            filename,
            rowCount: summary.RowCount,
            errorCount: summary.ErrorCount,
            status: summary.Status,
            actor: actor.UserId);

        db.Set<ImportBatch>().Add(batch);

        foreach (var outcome in rowOutcomes)
        {
            var mappedJson = outcome.OverrideMappedJson
                ?? (outcome.IsError
                    ? JsonSerializer.Serialize(new { externalId = outcome.ExternalId, leaseBookId = (Guid?)null }, JsonOpts)
                    : JsonSerializer.Serialize(new { externalId = outcome.ExternalId, leaseBookId = outcome.LeaseBookId }, JsonOpts));

            var errorsJson = outcome.IsError
                ? JsonSerializer.Serialize(
                    new[] { new { field = outcome.ErrorField, reason = outcome.ErrorReason } }, JsonOpts)
                : null;

            db.Set<ImportRow>().Add(ImportRow.Create(
                batch.Id,
                outcome.RowNumber,
                outcome.RawJson,
                mappedJson,
                outcome.IsError ? "error" : "posted",
                errorsJson));
        }

        await db.SaveChangesAsync(ct);

        return new ImportBatchResult(
            batch.Id,
            summary.RowCount,
            summary.ErrorCount,
            summary.Counts,
            batchErrors);
    }

    // -------------------------------------------------------------------------
    // Per-kind import methods
    // -------------------------------------------------------------------------

    private async Task ImportOwnersAsync(
        ImportResult<OwnerRow> parsed,
        List<RowOutcome> outcomes,
        CancellationToken ct)
    {
        AddParseErrorOutcomes(parsed.Errors, outcomes);

        foreach (var (row, rowNumber) in ImportSourceRows.AssignNumbers(parsed.Rows, parsed.Errors))
        {
            var rawJson = SerializeRaw(new { row.ExternalId, row.Name, row.Reserve });
            Guid leaseBookId;
            try
            {
                leaseBookId = await sender.Send(
                    new CreateOwner(row.Name, null, null, null, null, row.Reserve), ct);
            }
            catch (Exception ex)
            {
                logger.LogError(
                    LogEvents.ImportRowFailed,
                    ex,
                    "Import row failed. Kind={EntityKind} RowNumber={RowNumber}",
                    "owners", rowNumber);

                outcomes.Add(RowOutcome.Error(
                    rowNumber,
                    row.ExternalId,
                    rawJson,
                    "*",
                    "This row could not be imported. Check the values and try again."));
                continue;
            }

            outcomes.Add(RowOutcome.Success(rowNumber, row.ExternalId, leaseBookId, rawJson));
        }
    }

    private async Task ImportPropertiesAsync(
        ImportResult<PropertyRow> parsed,
        List<RowOutcome> outcomes,
        CancellationToken ct)
    {
        AddParseErrorOutcomes(parsed.Errors, outcomes);

        var ownerMap = await resolver.BuildMapAsync(AppFolioImportCatalog.Owners, ct);

        foreach (var (row, rowNumber) in ImportSourceRows.AssignNumbers(parsed.Rows, parsed.Errors))
        {
            var rawJson = SerializeRaw(new { row.ExternalId, row.ExternalOwnerId, row.Address });

            if (!ownerMap.TryGetValue(row.ExternalOwnerId, out var ownerId))
            {
                outcomes.Add(RowOutcome.Error(rowNumber, row.ExternalId, rawJson,
                    "external_owner_id",
                    $"'{row.ExternalOwnerId}' not found in imported owners"));
                continue;
            }

            Guid leaseBookId;
            try
            {
                leaseBookId = await sender.Send(
                    new CreateProperty(ownerId, row.Address, null, null, null, null), ct);
            }
            catch (Exception ex)
            {
                logger.LogError(
                    LogEvents.ImportRowFailed,
                    ex,
                    "Import row failed. Kind={EntityKind} RowNumber={RowNumber}",
                    "properties", rowNumber);

                outcomes.Add(RowOutcome.Error(
                    rowNumber,
                    row.ExternalId,
                    rawJson,
                    "*",
                    "This row could not be imported. Check the values and try again."));
                continue;
            }

            outcomes.Add(RowOutcome.Success(rowNumber, row.ExternalId, leaseBookId, rawJson));
        }
    }

    private async Task ImportUnitsAsync(
        ImportResult<MigratorModel.UnitRow> parsed,
        List<RowOutcome> outcomes,
        CancellationToken ct)
    {
        AddParseErrorOutcomes(parsed.Errors, outcomes);

        var propertyMap = await resolver.BuildMapAsync(AppFolioImportCatalog.Properties, ct);

        foreach (var (row, rowNumber) in ImportSourceRows.AssignNumbers(parsed.Rows, parsed.Errors))
        {
            var rawJson = SerializeRaw(new { row.ExternalId, row.ExternalPropertyId, row.Label, row.Rent, row.Status });

            if (!propertyMap.TryGetValue(row.ExternalPropertyId, out var propertyId))
            {
                outcomes.Add(RowOutcome.Error(rowNumber, row.ExternalId, rawJson,
                    "external_property_id",
                    $"'{row.ExternalPropertyId}' not found in imported properties"));
                continue;
            }

            var availability = NormaliseUnitAvailability(row.Status);
            Guid leaseBookId;
            try
            {
                leaseBookId = await sender.Send(
                    new CreateUnit(propertyId, row.Label, row.Rent, availability), ct);
            }
            catch (Exception ex)
            {
                logger.LogError(
                    LogEvents.ImportRowFailed,
                    ex,
                    "Import row failed. Kind={EntityKind} RowNumber={RowNumber}",
                    "units", rowNumber);

                outcomes.Add(RowOutcome.Error(
                    rowNumber,
                    row.ExternalId,
                    rawJson,
                    "*",
                    "This row could not be imported. Check the values and try again."));
                continue;
            }

            outcomes.Add(RowOutcome.Success(rowNumber, row.ExternalId, leaseBookId, rawJson));
        }
    }

    private async Task ImportTenantsLeasesAsync(
        ImportResult<TenantLeaseRow> parsed,
        List<RowOutcome> outcomes,
        CancellationToken ct)
    {
        AddParseErrorOutcomes(parsed.Errors, outcomes);

        var unitMap = await resolver.BuildMapAsync(AppFolioImportCatalog.Units, ct);

        foreach (var (row, rowNumber) in ImportSourceRows.AssignNumbers(parsed.Rows, parsed.Errors))
        {
            var rawJson = SerializeRaw(new
            {
                row.ExternalId,
                row.ExternalUnitId,
                row.DisplayName,
                row.StartDate,
                row.EndDate,
                row.Rent,
                row.DepositRequired,
                row.Status,
            });

            if (!unitMap.TryGetValue(row.ExternalUnitId, out var unitId))
            {
                outcomes.Add(RowOutcome.Error(rowNumber, row.ExternalId, rawJson,
                    "external_unit_id",
                    $"'{row.ExternalUnitId}' not found in imported units"));
                continue;
            }

            // A past lease with no end date would charge rent on every later run, and CreateLease
            // refuses it (#784). Refuse the row here, with the reason, before its tenant is created:
            // the generic catch below would leave the tenant behind and say only "check the values".
            var leaseStatus = NormaliseLeaseStatus(row.Status);
            if (leaseStatus == "ended" && row.EndDate is null)
            {
                outcomes.Add(RowOutcome.Error(rowNumber, row.ExternalId, rawJson,
                    "end_date",
                    "A past or ended lease needs its lease end date. Add it to this row and import again."));
                continue;
            }

            // Create Tenant first, then Lease.
            var tenantLifecycleStatus = NormaliseTenantLifecycleStatus(row.Status);
            Guid tenantId;
            try
            {
                tenantId = await sender.Send(
                    new CreateTenant(row.DisplayName, null, null, tenantLifecycleStatus), ct);
            }
            catch (Exception ex)
            {
                logger.LogError(
                    LogEvents.ImportRowFailed,
                    ex,
                    "Import row failed. Kind={EntityKind} RowNumber={RowNumber}",
                    "tenants_leases", rowNumber);

                outcomes.Add(RowOutcome.Error(
                    rowNumber,
                    row.ExternalId,
                    rawJson,
                    "*",
                    "This row could not be imported. Check the values and try again."));
                continue;
            }

            Guid leaseId;
            try
            {
                leaseId = await sender.Send(
                    new CreateLease(tenantId, unitId, row.StartDate, row.EndDate,
                        row.Rent, row.DepositRequired, leaseStatus), ct);
            }
            catch (Exception ex)
            {
                logger.LogError(
                    LogEvents.ImportRowFailed,
                    ex,
                    "Import row failed. Kind={EntityKind} RowNumber={RowNumber}",
                    "tenants_leases", rowNumber);

                outcomes.Add(RowOutcome.Error(
                    rowNumber,
                    row.ExternalId,
                    rawJson,
                    "*",
                    "This row could not be imported. Check the values and try again."));
                continue;
            }

            // The lease id is the primary id; also store tenantId for 3.2 balance resolution.
            var mappedJson = JsonSerializer.Serialize(
                new { externalId = row.ExternalId, leaseBookId = leaseId, tenantId }, JsonOpts);

            outcomes.Add(new RowOutcome(rowNumber, row.ExternalId, leaseId, rawJson,
                mappedJson, IsError: false, null, null));
        }
    }

    // -------------------------------------------------------------------------
    // Shared utilities
    // -------------------------------------------------------------------------

    private static void AddParseErrorOutcomes(IReadOnlyList<RowError> parseErrors, List<RowOutcome> outcomes)
    {
        foreach (var e in parseErrors)
            outcomes.Add(RowOutcome.Error(e.RowNumber, string.Empty, "{}", e.Field, e.Reason));
    }

    private static string SerializeRaw(object obj) =>
        JsonSerializer.Serialize(obj, JsonOpts);

    private static string NormaliseUnitAvailability(string raw) => raw.ToLowerInvariant() switch
    {
        "unavailable" or "not available" or "offline" => "unavailable",
        _ => "available",
    };

    private static string NormaliseTenantLifecycleStatus(string raw) => raw.ToLowerInvariant() switch
    {
        "evicting" => "evicting",
        "past" or "former" or "ended" => "past",
        _ => "current",
    };

    private static string NormaliseLeaseStatus(string raw) => raw.ToLowerInvariant() switch
    {
        "ended" or "past" or "former" => "ended",
        "pending" => "pending",
        _ => "active",
    };

    private static EntityApplication Apply<TRow>(
        AppFolioImportDefinition<TRow> definition,
        Func<EntityImportService, ImportResult<TRow>, List<RowOutcome>, CancellationToken, Task> apply)
        where TRow : class =>
        new(
            definition,
            (service, csv, outcomes, ct) => apply(service, definition.Read(csv), outcomes, ct));

    private static IReadOnlyDictionary<AppFolioImportDefinition, EntityApplication> CreateApplications(
        IReadOnlyList<EntityApplication> entries)
    {
        var duplicate = entries.GroupBy(entry => entry.Definition).FirstOrDefault(group => group.Count() > 1);
        if (duplicate is not null)
            throw new InvalidOperationException(
                $"Duplicate entity application for {duplicate.Key.PersistedName}.");

        var expected = AppFolioImportCatalog.ForFamily(AppFolioImportFamily.Entity).ToHashSet();
        var actual = entries.Select(entry => entry.Definition).ToHashSet();
        if (!expected.SetEquals(actual))
            throw new InvalidOperationException("Entity applications must cover the AppFolio entity catalog exactly.");

        return entries.ToDictionary(entry => entry.Definition);
    }

    // -------------------------------------------------------------------------
    // Private outcome record for staging results before the batch id is known
    // -------------------------------------------------------------------------

    private sealed record RowOutcome(
        int RowNumber,
        string ExternalId,
        Guid? LeaseBookId,
        string RawJson,
        string? OverrideMappedJson, // non-null only for tenants+leases (stores extra fields)
        bool IsError,
        string? ErrorField,
        string? ErrorReason)
    {
        public static RowOutcome Success(int rowNumber, string externalId, Guid leaseBookId, string rawJson) =>
            new(rowNumber, externalId, leaseBookId, rawJson, null, false, null, null);

        public static RowOutcome Error(int rowNumber, string externalId, string rawJson, string field, string reason) =>
            new(rowNumber, externalId, null, rawJson, null, true, field, reason);
    }

    private sealed record EntityApplication(
        AppFolioImportDefinition Definition,
        Func<EntityImportService, Stream, List<RowOutcome>, CancellationToken, Task> Run);
}
