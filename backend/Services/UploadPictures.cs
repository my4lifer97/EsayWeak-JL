using System.Diagnostics;
using System.IO.Compression;

namespace BarberSaas.Api.Services;

// The pictures to look at inside an uploaded file: the photo itself, stills of a video, the pages of a PDF,
// the pictures inside an Office file. Sound, text and contacts have none. Needs ffmpeg and pdftoppm on the
// server (backend/railpack.json); without them those files can't be checked and are refused.
public static class UploadPictures
{
    public const int MaxPerFile = 20;
    private const int MaxPlainBytes = 10 * 1024 * 1024;
    private const int MinInsideBytes = 3 * 1024; // smaller ones inside a document are bullets and icons
    private const int MaxInsideBytes = 20 * 1024 * 1024;
    private static readonly TimeSpan MaxTime = TimeSpan.FromSeconds(60);
    // A few at a time: decoding video takes the memory and processor the whole site runs on.
    private static readonly SemaphoreSlim Tools = new(2);

    public record Picture(byte[] Data, string ContentType);

    // The file can't be opened (damaged, or locked with a password), so nobody can say what is in it.
    public class UnreadableException(string message) : Exception(message);

    // `file` already passed the upload's own rules, so its extension matches its first bytes.
    public static async Task<List<Picture>> FromAsync(IFormFile file, CancellationToken ct)
    {
        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        switch (ext)
        {
            case ".jpg" or ".jpeg" or ".png" or ".webp":
                var data = await ReadAsync(file, ct);
                if (data.Length <= MaxPlainBytes && !IsAnimatedPng(data)) return [new(data, TypeOf(data)!)];
                return await ToolAsync(data, folder => Stills(ext == ".png" ? "apng" : null, folder), ct);
            case ".gif":
                return await ToolAsync(await ReadAsync(file, ct), folder => Stills("gif", folder), ct);
            case ".mp4" or ".m4v" or ".mov" or ".3gp":
                return await VideoAsync(file, "mov", ct);
            case ".webm":
                return await VideoAsync(file, "matroska", ct);
            case ".pdf":
                return await ToolAsync(await ReadAsync(file, ct), folder => ("pdftoppm",
                    ["-jpeg", "-scale-to", "768", "-l", $"{MaxPerFile}", Path.Combine(folder, "in"), Path.Combine(folder, "out")]), ct);
            case ".docx" or ".xlsx" or ".pptx":
                return await InsideZipAsync(file, ct);
            case ".doc" or ".xls" or ".ppt":
                return await InsideOldOfficeAsync(await ReadAsync(file, ct), ct);
            default:
                return [];
        }
    }

    // The same picture drawn again into a new file, the right way up: whatever was hidden in the old one (code,
    // where it was taken, which phone) stays behind. Only the colour profile is carried over, or photos turn dull.
    // A moving PNG keeps its first picture. Null for a file that isn't a picture.
    public static async Task<byte[]?> CleanAsync(IFormFile file, CancellationToken ct)
    {
        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        (string Format, string[] Save, string Out)? how = ext switch
        {
            ".jpg" or ".jpeg" => ("jpeg_pipe", ["-frames:v", "1", "-q:v", "2"], "out.jpg"),
            ".png" => ("png_pipe", ["-frames:v", "1"], "out.png"),
            ".webp" => ("webp_pipe", ["-frames:v", "1", "-c:v", "libwebp", "-quality", "90"], "out.webp"),
            ".gif" => ("gif", ["-vf", "split[a][b];[a]palettegen[p];[b][p]paletteuse"], "out.gif"),
            _ => null,
        };
        if (how is not { } h) return null;
        return (await ToolAsync(await ReadAsync(file, ct), folder => ("ffmpeg",
            ["-v", "error", "-nostdin", "-bitexact", "-protocol_whitelist", "file,pipe", "-threads", "1", "-max_pixels", MaxPixels, "-f", h.Format,
             "-i", Path.Combine(folder, "in"), "-map_metadata", "-1", .. h.Save, Path.Combine(folder, h.Out)]), ct))[0].Data;
    }

    // A tiny file can unpack to a picture that fills the server's memory.
    private const string MaxPixels = "100000000";

    private static string? TypeOf(ReadOnlySpan<byte> h)
    {
        foreach (var type in (string[])["image/jpeg", "image/png", "image/webp"])
            if (ImageUpload.HasSignature(h, type)) return type;
        return null;
    }

    // Phones play these, and only the first picture would be looked at.
    private static bool IsAnimatedPng(byte[] data) =>
        TypeOf(data) == "image/png" && data.AsSpan(0, Math.Min(data.Length, 64 * 1024)).IndexOf("acTL"u8) >= 0;

    private static async Task<byte[]> ReadAsync(IFormFile file, CancellationToken ct)
    {
        using var buffer = new MemoryStream((int)file.Length);
        await file.CopyToAsync(buffer, ct);
        return buffer.ToArray();
    }

    private const string Small = "scale='min(768,iw)':-2";

    private static (string, string[]) Stills(string? format, string folder) => ("ffmpeg",
        ["-v", "error", "-nostdin", "-protocol_whitelist", "file", "-threads", "1", "-max_pixels", MaxPixels, .. format is null ? (string[])[] : ["-f", format],
         "-i", Path.Combine(folder, "in"), "-vf", Small, "-fps_mode", "vfr", "-frames:v", $"{MaxPerFile}", Path.Combine(folder, "out-%03d.jpg")]);

    // Stills spread over the whole video. Only key frames are decoded (phones write about one a second), which
    // keeps a 60MB video to a second or two.
    private static async Task<List<Picture>> VideoAsync(IFormFile file, string format, CancellationToken ct)
    {
        await using var stream = file.OpenReadStream();
        return await ToolAsync(stream, async folder =>
        {
            var path = Path.Combine(folder, "in");
            var length = await RunAsync("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-f", format, "-show_entries", "format=duration", "-of", "csv=p=0", path], ct);
            // A recording made in a browser has no length written in it; two seconds apart then.
            var every = double.TryParse(length, System.Globalization.CultureInfo.InvariantCulture, out var seconds) && seconds > 0 ? seconds / MaxPerFile : 2;
            var step = every.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
            return ("ffmpeg",
                ["-v", "error", "-nostdin", "-protocol_whitelist", "file", "-threads", "1", "-max_pixels", MaxPixels, "-skip_frame", "nokey", "-f", format, "-i", path, "-an", "-sn",
                 "-vf", $"select='isnan(prev_selected_t)+gte(t-prev_selected_t,{step})',{Small}", "-fps_mode", "vfr", "-frames:v", $"{MaxPerFile}", Path.Combine(folder, "out-%03d.jpg")]);
        }, ct);
    }

    private static async Task<List<Picture>> InsideZipAsync(IFormFile file, CancellationToken ct)
    {
        try
        {
            await using var stream = file.OpenReadStream();
            using var zip = new ZipArchive(stream, ZipArchiveMode.Read);
            var found = new List<Picture>();
            foreach (var entry in zip.Entries.Where(e => e.Length is >= MinInsideBytes and <= MaxInsideBytes))
            {
                if (found.Count == MaxPerFile) break;
                // Read by its real first bytes, not its name, and never past the size it claims (zip bombs).
                await using var content = entry.Open();
                var head = new byte[12];
                var read = await content.ReadAtLeastAsync(head, head.Length, throwOnEndOfStream: false, ct);
                if (TypeOf(head.AsSpan(0, read)) is not { } type) continue;
                var data = new byte[entry.Length];
                head.AsSpan(0, read).CopyTo(data);
                await content.ReadAtLeastAsync(data.AsMemory(read), data.Length - read, throwOnEndOfStream: false, ct);
                if (data.Length <= MaxPlainBytes) found.Add(new(data, type));
                else found.AddRange(await ToolAsync(data, folder => Stills(null, folder), ct));
            }
            return found;
        }
        catch (Exception ex) when (ex is InvalidDataException or ArgumentException or IOException or NotSupportedException) { throw new UnreadableException(ex.Message); }
    }

    // The old Office files keep their photos as they are, one after another: cut out from each photo's first bytes.
    private static async Task<List<Picture>> InsideOldOfficeAsync(byte[] data, CancellationToken ct)
    {
        var starts = new List<int>();
        for (var at = 0; at < data.Length && starts.Count < MaxPerFile; at++)
        {
            var next = data.AsSpan(at).IndexOfAny((byte)0xFF, (byte)0x89);
            if (next < 0) break;
            at += next;
            // "FF D8 FF" is also met inside a photo's own small preview; it is then just looked at twice.
            if (data.Length - at >= MinInsideBytes && TypeOf(data.AsSpan(at, 12)) is not null) starts.Add(at);
        }
        var found = new List<Picture>();
        foreach (var start in starts)
            try { found.AddRange((await ToolAsync(data.AsSpan(start, Math.Min(MaxInsideBytes, data.Length - start)).ToArray(), folder => Stills(null, folder), ct)).Take(1)); }
            catch (UnreadableException) { } // those bytes weren't a photo after all
        return found;
    }

    private static Task<List<Picture>> ToolAsync(byte[] data, Func<string, (string, string[])> command, CancellationToken ct) =>
        ToolAsync(new MemoryStream(data), folder => Task.FromResult(command(folder)), ct);

    // Writes the file to a folder of its own, runs the command there and reads the pictures it left ("out*").
    private static async Task<List<Picture>> ToolAsync(Stream input, Func<string, Task<(string Program, string[] Args)>> command, CancellationToken ct)
    {
        await Tools.WaitAsync(ct);
        var folder = Directory.CreateTempSubdirectory("upload-").FullName;
        try
        {
            await using (var file = File.Create(Path.Combine(folder, "in"))) await input.CopyToAsync(file, ct);
            var (program, args) = await command(folder);
            await RunAsync(program, args, ct);
            var found = new List<Picture>();
            foreach (var path in Directory.GetFiles(folder, "out*").Order())
                found.Add(new(await File.ReadAllBytesAsync(path, ct), "image/jpeg"));
            return found.Count > 0 ? found : throw new UnreadableException($"{program} found no picture");
        }
        finally
        {
            Tools.Release();
            Directory.Delete(folder, recursive: true);
        }
    }

    internal static async Task<string> RunAsync(string program, string[] args, CancellationToken ct, int alsoFine = 0, TimeSpan? maxTime = null)
    {
        using var process = new Process { StartInfo = new(program, args) { RedirectStandardOutput = true, RedirectStandardError = true } };
        process.Start(); // throws when the program isn't installed
        using var time = CancellationTokenSource.CreateLinkedTokenSource(ct);
        time.CancelAfter(maxTime ?? MaxTime);
        try
        {
            var output = process.StandardOutput.ReadToEndAsync(time.Token);
            var errors = process.StandardError.ReadToEndAsync(time.Token);
            await process.WaitForExitAsync(time.Token);
            return process.ExitCode == 0 || process.ExitCode == alsoFine ? await output : throw new UnreadableException($"{program}: {TextCut.Cut(await errors, 300)}");
        }
        catch (OperationCanceledException)
        {
            process.Kill(entireProcessTree: true);
            throw;
        }
    }
}
