namespace BarberSaas.Api.Services;

// What an owner may share on their page: photos (the rules of ImageUpload), up to MaxPhotos in one post, or a short video.
public static class PostMedia
{
    public const long MaxVideoBytes = 60 * 1024 * 1024;
    // Above the file limit, so a too-big video still gets Error and not a bare "Invalid request".
    public const long MaxRequestBytes = 2 * MaxVideoBytes;
    public const int MaxPosts = 60;
    public const int MaxPhotos = 20; // as many as Instagram allows (owner, 2027-01-01)
    public const int MaxPinned = 3;
    public const long MaxBytesPerBusiness = 600L * 1024 * 1024;
    public const int MaxCaptionLength = 1000;
    public const string Error = "Please choose a photo up to 5MB or a video (MP4, MOV, WEBM) up to 60MB.";

    // The extension to save a video under, or null if its first bytes aren't a video's. An iPhone's
    // MOV is the same container as MP4 and is saved as one, because browsers refuse "video/quicktime".
    public static async Task<string?> VideoExtensionAsync(IFormFile file)
    {
        if (file.Length is 0 or > MaxVideoBytes) return null;
        var head = new byte[12];
        await using var stream = file.OpenReadStream();
        var read = await stream.ReadAtLeastAsync(head, head.Length, throwOnEndOfStream: false);
        var h = head.AsSpan(0, read);
        return Path.GetExtension(file.FileName).ToLowerInvariant() switch
        {
            ".mp4" or ".mov" or ".m4v" when h.Length >= 8 && h[4..8].SequenceEqual("ftyp"u8) => ".mp4",
            ".webm" when h.StartsWith((byte[])[0x1A, 0x45, 0xDF, 0xA3]) => ".webm",
            _ => null,
        };
    }
}
