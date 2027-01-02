using System.IO.Compression;
using System.Text;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace BarberSaas.Api.Tests.Services;

// The real ClamAV, with a list of one made-up virus.
public class VirusScanTests : IDisposable
{
    private const string Virus = "this-is-our-made-up-virus-for-tests";
    private readonly string _list = Directory.CreateTempSubdirectory().FullName;
    public void Dispose() => Directory.Delete(_list, true);

    private ClamVirusScan Scan() => new(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["VirusScan:Folder"] = _list, ["VirusScan:Enabled"] = "true" }).Build(), null!);

    private static FormFile File_(byte[] data, string name) => new(new MemoryStream(data), 0, data.Length, "file", name);

    [Fact]
    public async Task Finds_it_also_inside_a_document()
    {
        File.WriteAllText(Path.Combine(_list, "test.ndb"), $"Made.Up:0:*:{Convert.ToHexString(Encoding.ASCII.GetBytes(Virus)).ToLowerInvariant()}\n");
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, true))
            using (var s = zip.CreateEntry("word/x.bin").Open()) s.Write(Encoding.ASCII.GetBytes($"some text {Virus} more text"));
        var fine = File_("%PDF-1.4 a price list"u8.ToArray(), "a.pdf");
        Assert.Null(await Scan().FindAsync([fine], default));
        Assert.StartsWith("Made.Up", await Scan().FindAsync([fine, File_(buffer.ToArray(), "a.docx")], default));
    }

    [Fact]
    public async Task Without_a_list_nothing_passes() =>
        await Assert.ThrowsAsync<InvalidOperationException>(() => Scan().FindAsync([File_("%PDF-1.4"u8.ToArray(), "a.pdf")], default));
}
