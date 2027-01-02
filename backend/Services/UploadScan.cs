namespace BarberSaas.Api.Services;

// Every photo, video and document that someone uploads is looked at before it is saved: nothing sexual or
// violent gets in (owner, 2027-01-02). Called by each upload after its own rules; UploadScanTests goes over all
// of them, so a new upload has to be added there. Files a customer sends on WhatsApp itself don't pass here.
public class UploadScan(IPictureCheck check, ILogger<UploadScan> logger)
{
    public const string Refused = "This can't be uploaded: it looks sexual or violent.";
    public const string Unreadable = "This file can't be opened for checking, so it can't be uploaded.";
    public const string NotNow = "The file couldn't be checked right now. Please try again in a moment.";
    private const int AtOnce = 4;

    // The answer to give when the files may not be saved, or null when they are fine. `who` is for the log.
    public async Task<(int Status, string Error)?> CheckAsync(string who, params IEnumerable<IFormFile?> files)
    {
        if (!check.Enabled) return null;
        foreach (var file in files)
        {
            if (file is null) continue;
            try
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
                if (found is null) continue;
                logger.LogWarning("Upload refused ({Category}) from {Who}", found, who);
                return (400, Refused);
            }
            catch (UploadPictures.UnreadableException ex)
            {
                logger.LogInformation("Upload from {Who} can't be opened for checking: {Reason}", who, ex.Message);
                return (400, Unreadable);
            }
            catch (Exception ex)
            {
                // Refused rather than let through unseen.
                logger.LogError(ex, "Upload from {Who} couldn't be checked", who);
                return (503, NotNow);
            }
        }
        return null;
    }
}
