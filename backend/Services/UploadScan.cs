namespace BarberSaas.Api.Services;

// Every file that someone uploads goes through here before it is saved (owner, 2027-01-02):
// 1. documents and videos are scanned for viruses (IVirusScan);
// 2. pictures are replaced by a clean copy (UploadPictures.CleanAsync), and only the copy is saved;
// 3. nothing sexual or violent gets in (IPictureCheck).
// Called by each upload after its own rules; UploadScanTests goes over all of them, so a new upload has to be
// added there. Files a customer sends on WhatsApp itself don't pass here.
public class UploadScan(IPictureCheck check, IVirusScan viruses, IConfiguration config, ILogger<UploadScan> logger)
{
    public const string Refused = "This can't be uploaded: it looks sexual or violent.";
    public const string Dangerous = "This file can't be uploaded: it may hold harmful code.";
    public const string Unreadable = "This file can't be opened for checking, so it can't be uploaded.";
    public const string NotNow = "The file couldn't be checked right now. Please try again in a moment.";
    private const int AtOnce = 4;

    // What people download and open. Voice messages aren't here: each would wait for the scan.
    private static readonly HashSet<string> Scanned =
        [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".mp4", ".m4v", ".mov", ".3gp", ".webm"];

    public record Answer(int Status, string Error);

    // One file: what to save, or why not.
    public async Task<(IFormFile File, Answer? No)> TakeAsync(string who, IFormFile file)
    {
        var (files, no) = await TakeAsync(who, [file]);
        return (files[0], no);
    }

    // The files to save instead of the ones that came, in the same order, or why none may be. `who` is for the log.
    public async Task<(IReadOnlyList<IFormFile> Files, Answer? No)> TakeAsync(string who, IReadOnlyList<IFormFile> files)
    {
        try
        {
            if (viruses.Enabled && files.Where(f => Scanned.Contains(Ending(f))).ToList() is { Count: > 0 } risky
                && await viruses.FindAsync(risky, default) is { } virus)
            {
                logger.LogWarning("Upload refused (virus scan: {Virus}) from {Who}", virus, who);
                return (files, new(400, Dangerous));
            }
            var clean = new List<IFormFile>();
            foreach (var file in files) clean.Add(config.GetValue("Uploads:CleanPictures", true) ? await CleanAsync(file) : file);
            if (check.Enabled)
                foreach (var file in clean)
                    if (await FindAsync(file) is { } found)
                    {
                        logger.LogWarning("Upload refused ({Category}) from {Who}", found, who);
                        return (files, new(400, Refused));
                    }
            return (clean, null);
        }
        catch (UploadPictures.UnreadableException ex)
        {
            logger.LogInformation("Upload from {Who} can't be opened for checking: {Reason}", who, ex.Message);
            return (files, new(400, Unreadable));
        }
        catch (Exception ex)
        {
            // Refused rather than let through unseen.
            logger.LogError(ex, "Upload from {Who} couldn't be checked", who);
            return (files, new(503, NotNow));
        }
    }

    private static string Ending(IFormFile file) => Path.GetExtension(file.FileName).ToLowerInvariant();

    private static async Task<IFormFile> CleanAsync(IFormFile file) =>
        await UploadPictures.CleanAsync(file, default) is not { } data ? file
            : new FormFile(new MemoryStream(data), 0, data.Length, file.Name, file.FileName) { Headers = file.Headers };

    private async Task<string?> FindAsync(IFormFile file)
    {
        string? found = null;
        using var stop = new CancellationTokenSource();
        var pictures = await UploadPictures.FromAsync(file, stop.Token);
        try
        {
            await Parallel.ForEachAsync(pictures, new ParallelOptions { MaxDegreeOfParallelism = AtOnce, CancellationToken = stop.Token }, async (p, ct) =>
            {
                if (await check.FindAsync(p.Data, p.ContentType, ct) is not { } what) return;
                found = what;
                stop.Cancel(); // one is enough
            });
        }
        catch (OperationCanceledException) when (found is not null) { }
        return found;
    }
}
