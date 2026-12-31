namespace BarberSaas.Api.Services;

// What can be sent in the app's direct chat (AppChatService): what the website's Chats page allows
// (ChatFiles) and also videos, voice messages, a contact and more kinds of documents. Decided by the
// extension and the file's first bytes, never by the type the phone claims.
public static class AppChatMedia
{
    public const long MaxBytes = 16 * 1024 * 1024;
    public const long MaxVideoBytes = 25 * 1024 * 1024;
    // Above the file limits, so a too-big file still gets Error and not a bare "Invalid request".
    public const long MaxRequestBodyBytes = 60 * 1024 * 1024;
    public const string Error = "Send a photo, a video up to 25MB, a voice message, or a document (PDF, Word, Excel, PowerPoint, text) up to 16MB.";

    // Files are kept in the database for 90 days (ConversationStateCleanupWorker). Voice messages are
    // small and many, so a customer may send more files a day than on WhatsApp.
    public const int MaxPerCustomerPerDay = 60;
    public const long MaxBytesPerCustomerPerDay = 100L * 1024 * 1024;
    public const long MaxBytesPerBusiness = 1024L * 1024 * 1024;

    public const string Contact = "text/vcard";

    private static readonly Dictionary<string, string> Types = new()
    {
        [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".png"] = "image/png", [".webp"] = "image/webp", [".gif"] = "image/gif",
        // An iPhone's MOV is the same container as MP4.
        [".mp4"] = "video/mp4", [".m4v"] = "video/mp4", [".mov"] = "video/mp4", [".3gp"] = "video/3gpp", [".webm"] = "video/webm",
        [".m4a"] = "audio/mp4", [".aac"] = "audio/aac", [".mp3"] = "audio/mpeg", [".ogg"] = "audio/ogg", [".wav"] = "audio/wav", [".weba"] = "audio/webm",
        [".pdf"] = "application/pdf",
        [".doc"] = "application/msword", [".xls"] = "application/vnd.ms-excel", [".ppt"] = "application/vnd.ms-powerpoint",
        [".docx"] = "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        [".xlsx"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        [".pptx"] = "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        [".txt"] = "text/plain; charset=utf-8", [".csv"] = "text/csv; charset=utf-8", [".vcf"] = Contact,
    };

    // The content type to store it with, or null if it can't be sent.
    public static async Task<string?> ValidateAsync(IFormFile file)
    {
        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (!Types.TryGetValue(ext, out var type)) return null;
        if (file.Length == 0 || file.Length > (type.StartsWith("video/") ? MaxVideoBytes : MaxBytes)) return null;

        var head = new byte[512];
        await using var stream = file.OpenReadStream();
        var read = await stream.ReadAtLeastAsync(head, head.Length, throwOnEndOfStream: false);
        return Matches(ext, type, head.AsSpan(0, read)) ? type : null;
    }

    private static bool Matches(string ext, string type, ReadOnlySpan<byte> h) => ext switch
    {
        ".mp4" or ".m4v" or ".mov" or ".3gp" or ".m4a" => h.Length >= 8 && h[4..8].SequenceEqual("ftyp"u8),
        ".webm" or ".weba" => h.StartsWith((byte[])[0x1A, 0x45, 0xDF, 0xA3]),
        ".aac" => h.Length >= 2 && h[0] == 0xFF && (h[1] & 0xF6) == 0xF0,
        ".mp3" => h.StartsWith("ID3"u8) || (h.Length >= 2 && h[0] == 0xFF && (h[1] & 0xE0) == 0xE0),
        ".ogg" => h.StartsWith("OggS"u8),
        ".wav" => h.Length >= 12 && h.StartsWith("RIFF"u8) && h[8..12].SequenceEqual("WAVE"u8),
        ".gif" => h.StartsWith("GIF8"u8),
        ".pdf" => h.StartsWith("%PDF"u8),
        ".docx" or ".xlsx" or ".pptx" => h.StartsWith((byte[])[0x50, 0x4B, 0x03, 0x04]),
        ".doc" or ".xls" or ".ppt" => h.StartsWith((byte[])[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]),
        ".vcf" => h.StartsWith("BEGIN:VCARD"u8),
        // Text has no zero bytes; a program or an archive does.
        ".txt" or ".csv" => h.IndexOf((byte)0) < 0,
        _ => ImageUpload.HasSignature(h, type),
    };

    // A place someone sent: a message that is only this address (mobile/src/shared/Attach.tsx).
    private const string PlacePrefix = "https://maps.google.com/?q=";
    public static bool IsPlace(string text) =>
        text.StartsWith(PlacePrefix) && text.Length < 70 && text.AsSpan(PlacePrefix.Length).IndexOfAnyExcept("0123456789.,-") < 0;

    // What a message is, for a notification that can't show it (I18nService "push.*"); null: its own words say it.
    public static string? Word(string text, string? contentType) =>
        IsPlace(text) ? "push.place"
        : contentType == Contact ? "push.contact"
        : text.Length > 0 || contentType is null ? null
        : contentType.StartsWith("image/") ? "push.photo"
        : contentType.StartsWith("video/") ? "push.video"
        : contentType.StartsWith("audio/") ? "push.voice"
        : "push.file";
}
