using System.Collections.Concurrent;
using BarberSaas.Api.Services;

namespace BarberSaas.Api.Tests.Fakes;

// Records every picture it is asked about and gives the answer a test chose.
public class FakePictureCheck : IPictureCheck
{
    public ConcurrentQueue<(byte[] Data, string ContentType)> Seen { get; } = [];
    public bool Enabled { get; set; }
    public string? Finds { get; set; }
    public Exception? Throws { get; set; }

    public Task<string?> FindAsync(byte[] picture, string contentType, CancellationToken ct)
    {
        Seen.Enqueue((picture, contentType));
        return Throws is null ? Task.FromResult(Finds) : Task.FromException<string?>(Throws);
    }
}
