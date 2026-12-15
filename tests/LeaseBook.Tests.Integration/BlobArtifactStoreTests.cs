using System.Security.Cryptography;
using Azure;
using Azure.Storage;
using Azure.Storage.Blobs;
using DotNet.Testcontainers.Builders;
using LeaseBook.Modules.Reporting.Delivery;
using LeaseBook.Web.Reporting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

namespace LeaseBook.Tests.Integration;

public sealed class BlobArtifactStoreTests
{
    [Fact]
    public void Hosted_storage_requires_both_account_and_identity()
    {
        using var config = new ConfigurationManager();
        var services = new ServiceCollection();
        config["AZURE_CLIENT_ID"] = Guid.NewGuid().ToString();
        var local = new ServiceCollection();
        local.AddSingleton<IConfiguration>(config);
        local.AddStatementArtifacts(config);
        using var localProvider = local.BuildServiceProvider();
        using var scope = localProvider.CreateScope();
        scope.ServiceProvider.GetRequiredService<IArtifactStore>().ShouldBeOfType<LocalArtifactStore>();

        config["Reporting:RequireBlobStorage"] = "true";
        Should.Throw<InvalidOperationException>(() => services.AddStatementArtifacts(config));
        foreach (var invalid in new[] { "ab", "invalid/path", new string('a', 25) })
        {
            config["Reporting:ArtifactStorageAccount"] = invalid;
            Should.Throw<InvalidOperationException>(() => services.AddStatementArtifacts(config));
        }

        config["Reporting:ArtifactStorageAccount"] = "demostorage";
        services.AddStatementArtifacts(config);
        using var provider = services.BuildServiceProvider();
        provider.GetRequiredService<IArtifactStore>().ShouldBeOfType<BlobArtifactStore>();
        config["Reporting:RequireBlobStorage"] = null;
        config["AZURE_CLIENT_ID"] = Guid.Empty.ToString();
        Should.Throw<InvalidOperationException>(() => services.AddStatementArtifacts(config));
        config["AZURE_CLIENT_ID"] = "invalid";
        Should.Throw<InvalidOperationException>(() => services.AddStatementArtifacts(config));
        config["AZURE_CLIENT_ID"] = null;
        Should.Throw<InvalidOperationException>(() => services.AddStatementArtifacts(config));
    }

    [Fact]
    public async Task Issued_bytes_survive_new_clients_and_cannot_be_replaced()
    {
        var ct = TestContext.Current.CancellationToken;
        var secret = Convert.ToBase64String(RandomNumberGenerator.GetBytes(64));
        // Azurite 3.37.0. Shared credentials are confined to this disposable emulator.
        await using var emulator = new ContainerBuilder(
            "mcr.microsoft.com/azure-storage/azurite@sha256:830430c1da1a2d537e08f3e6764dd1f5ae00cf0346bcaf625b968ec3f0971fd5")
            .WithEnvironment("AZURITE_ACCOUNTS", $"testaccount:{secret}")
            .WithPortBinding(10000, true)
            .WithWaitStrategy(Wait.ForUnixContainer().UntilInternalTcpPortIsAvailable(10000))
            .Build();
        await emulator.StartAsync(ct);

        BlobContainerClient Client(string name) => new(
            new Uri($"http://{emulator.Hostname}:{emulator.GetMappedPublicPort(10000)}/testaccount/{name}"),
            new StorageSharedKeyCredential("testaccount", secret),
            new BlobClientOptions(BlobClientOptions.ServiceVersion.V2023_11_03));

        var container = Client("statements");
        await container.CreateAsync(cancellationToken: ct);
        IArtifactStore writer = new BlobArtifactStore(container);
        const string key = "issued.pdf";
        byte[] issued = [1, 2, 3];
        (await writer.GetAsync(key, ct)).ShouldBeNull();
        await writer.PutAsync(issued, key, ct);

        IArtifactStore replica = new BlobArtifactStore(Client("statements"));
        (await replica.GetAsync(key, ct)).ShouldBe(issued);
        await replica.PutAsync(issued, key, ct);
        await Should.ThrowAsync<IOException>(() => replica.PutAsync([4], key, ct));
        (await writer.GetAsync(key, ct)).ShouldBe(issued);

        var missing = new BlobArtifactStore(Client("unprovisioned"));
        var failure = await Should.ThrowAsync<RequestFailedException>(() => missing.GetAsync(key, ct));
        failure.ErrorCode.ShouldBe("ContainerNotFound");
    }
}
