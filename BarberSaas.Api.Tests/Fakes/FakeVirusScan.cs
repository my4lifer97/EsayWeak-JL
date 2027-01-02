using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Http;

namespace BarberSaas.Api.Tests.Fakes;

public class FakeVirusScan : IVirusScan
{
    public List<string> Scanned { get; } = [];
    public bool Enabled { get; set; }
    public string? Finds { get; set; }

    public Task<string?> FindAsync(IReadOnlyList<IFormFile> files, CancellationToken ct)
    {
        Scanned.AddRange(files.Select(f => f.FileName));
        return Task.FromResult(Finds);
    }
}
