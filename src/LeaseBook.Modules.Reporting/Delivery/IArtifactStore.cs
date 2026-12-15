namespace LeaseBook.Modules.Reporting.Delivery;

/// <summary>
/// Stores issued PDF bytes under opaque, unique artifact keys. Callers must never reuse
/// a key for different content. The hosted Blob store enforces this on every write.
/// </summary>
public interface IArtifactStore
{
    /// <summary>Stores <paramref name="bytes"/> under <paramref name="key"/>.</summary>
    Task PutAsync(byte[] bytes, string key, CancellationToken ct);

    /// <summary>
    /// Retrieves the bytes stored under <paramref name="key"/>.
    /// Returns null when no artifact exists for that key.
    /// </summary>
    Task<byte[]?> GetAsync(string key, CancellationToken ct);
}
