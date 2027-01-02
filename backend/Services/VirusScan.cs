namespace BarberSaas.Api.Services;

public interface IVirusScan
{
    bool Enabled { get; }
    // What was found in one of the files, or null. Throws when they couldn't be scanned.
    Task<string?> FindAsync(IReadOnlyList<IFormFile> files, CancellationToken ct);
}

// ClamAV, started for each scan and gone after it: kept loaded, its list of viruses holds over 1 GB of memory
// that is paid for all month (owner's choice of price, 2027-01-02). A scan takes some seconds more that way.
// VirusScan:Enabled turns it on and off. The list is kept beside the uploads, on the volume, so a new deploy doesn't
// fetch it again; the web server doesn't serve files of its kinds.
public class ClamVirusScan(IConfiguration config, IWebHostEnvironment env) : IVirusScan
{
    private static readonly SemaphoreSlim One = new(1); // one at a time, for the memory
    private static readonly TimeSpan MaxTime = TimeSpan.FromMinutes(3);

    public bool Enabled => config.GetValue("VirusScan:Enabled", false);
    private string List => config["VirusScan:Folder"] ?? Path.Combine(env.ContentRootPath, "wwwroot", "uploads", "virus-list");

    public async Task<string?> FindAsync(IReadOnlyList<IFormFile> files, CancellationToken ct)
    {
        await One.WaitAsync(ct);
        var folder = Directory.CreateTempSubdirectory("virus-").FullName;
        try
        {
            for (var i = 0; i < files.Count; i++)
            {
                await using var copy = File.Create(Path.Combine(folder, $"{i}"));
                await files[i].CopyToAsync(copy, ct);
            }
            // Leaves with 1 when something was found. Programs inside Office files (macros) count, and so does
            // a file too big to go through: ClamAV calls it clean otherwise.
            var said = await UploadPictures.RunAsync("clamscan",
                ["--recursive", "--infected", "--no-summary", "--stdout", "--alert-macros=yes", "--alert-exceeds-max=yes",
                 "--max-filesize=100M", "--max-scansize=300M", "--max-scantime=120000", $"--database={List}", folder], ct, alsoFine: 1, MaxTime);
            return said.Split('\n').FirstOrDefault(l => l.TrimEnd().EndsWith(" FOUND"))?.Split(": ")[^1].Trim();
        }
        // Here it is the scanner that failed, not the file.
        catch (UploadPictures.UnreadableException ex) { throw new InvalidOperationException(ex.Message, ex); }
        finally
        {
            One.Release();
            Directory.Delete(folder, recursive: true);
        }
    }

    // Fetches what is new since the last time; small, except the first time.
    public async Task UpdateAsync(CancellationToken ct)
    {
        Directory.CreateDirectory(List);
        var settings = Path.GetTempFileName();
        try
        {
            await File.WriteAllTextAsync(settings, $"DatabaseDirectory {List}\nDatabaseOwner {Environment.UserName}\nDatabaseMirror database.clamav.net\nTestDatabases no\n", ct);
            await UploadPictures.RunAsync("freshclam", ["--stdout", $"--config-file={settings}"], ct, maxTime: TimeSpan.FromMinutes(10));
        }
        finally { File.Delete(settings); }
    }
}

// Keeps the list of viruses up to date, twice a day.
public class VirusListWorker(ClamVirusScan scan, ILogger<VirusListWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (scan.Enabled && !ct.IsCancellationRequested)
        {
            var wait = TimeSpan.FromHours(12);
            try
            {
                await scan.UpdateAsync(ct);
                // A scan of a plain file, to see in the log that it works and how long people wait.
                var time = System.Diagnostics.Stopwatch.StartNew();
                var found = await scan.FindAsync([new FormFile(new MemoryStream("%PDF-1.4 hello"u8.ToArray()), 0, 14, "file", "a.pdf")], ct);
                logger.LogInformation("Virus list is up to date; a scan takes {Seconds:0.0} s ({Found})", time.Elapsed.TotalSeconds, found ?? "nothing found");
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                // Not sooner than an hour: ClamAV blocks an address that asks too often.
                wait = TimeSpan.FromHours(1);
                logger.LogError(ex, "Virus list couldn't be updated");
            }
            try { await Task.Delay(wait, ct); } catch (OperationCanceledException) { }
        }
    }
}
