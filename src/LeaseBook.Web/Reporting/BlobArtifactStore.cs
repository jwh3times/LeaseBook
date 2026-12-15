using Azure;
using Azure.Identity;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using Azure.Storage.Blobs.Specialized;
using LeaseBook.Modules.Reporting.Delivery;

namespace LeaseBook.Web.Reporting;

internal static class StatementArtifactRegistration
{
    public static void AddStatementArtifacts(this IServiceCollection services, IConfiguration config)
    {
        var account = config["Reporting:ArtifactStorageAccount"];
        var clientId = config["AZURE_CLIENT_ID"];
        if (account is null && !config.GetValue<bool>("Reporting:RequireBlobStorage"))
        {
            services.AddScoped<IArtifactStore, LocalArtifactStore>();
            return;
        }

        if (account is not { Length: >= 3 and <= 24 } || !account.All(char.IsAsciiLetterOrDigit)
            || !Guid.TryParse(clientId, out var id) || id == Guid.Empty)
        {
            throw new InvalidOperationException(
                "Statement storage requires Reporting:ArtifactStorageAccount and AZURE_CLIENT_ID.");
        }

        var credential = new ManagedIdentityCredential(ManagedIdentityId.FromUserAssignedClientId(id.ToString()));
        var endpoint = new Uri($"https://{account}.blob.core.windows.net/statements");
        services.AddSingleton<IArtifactStore>(new BlobArtifactStore(new BlobContainerClient(endpoint, credential)));
    }
}

internal sealed class BlobArtifactStore(BlobContainerClient container) : IArtifactStore
{
    public async Task PutAsync(byte[] bytes, string key, CancellationToken ct)
    {
        // A single Put Blob requires only add/action. Staging blocks would require overwrite access.
        var blob = container.GetBlockBlobClient(key);
        using var content = new MemoryStream(bytes, writable: false);
        try
        {
            await blob.UploadAsync(content, new BlobUploadOptions
            {
                Conditions = new BlobRequestConditions { IfNoneMatch = ETag.All },
                HttpHeaders = new BlobHttpHeaders { ContentType = "application/pdf" }
            }, ct);
        }
        catch (RequestFailedException ex) when (ex.ErrorCode == BlobErrorCode.BlobAlreadyExists)
        {
            var existing = await GetAsync(key, ct);
            if (!bytes.AsSpan().SequenceEqual(existing))
            {
                throw new IOException("An issued statement already exists with different content.", ex);
            }
        }
    }

    public async Task<byte[]?> GetAsync(string key, CancellationToken ct)
    {
        try
        {
            var download = await container.GetBlobClient(key).DownloadContentAsync(ct);
            return download.Value.Content.ToArray();
        }
        catch (RequestFailedException ex) when (ex.ErrorCode == BlobErrorCode.BlobNotFound)
        {
            return null;
        }
    }
}
