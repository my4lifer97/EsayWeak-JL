using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Text;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace BarberSaas.Api.Tests.Services;

// Getting the pictures out of uploaded files (needs ffmpeg and pdftoppm, like the server), and asking about one.
public class UploadPicturesTests
{
    private static async Task<byte[]> Make(string name, params string[] args)
    {
        var folder = Directory.CreateTempSubdirectory().FullName;
        try
        {
            using var p = Process.Start(new ProcessStartInfo("ffmpeg", ["-v", "error", "-f", "lavfi", .. args, Path.Combine(folder, name)]))!;
            await p.WaitForExitAsync();
            Assert.Equal(0, p.ExitCode);
            return await File.ReadAllBytesAsync(Path.Combine(folder, name));
        }
        finally { Directory.Delete(folder, true); }
    }

    // Noise, so that it is bigger than an icon.
    internal static Task<byte[]> Photo(string name = "a.jpg") => Make(name, "-i", "testsrc2=size=640x480", "-frames:v", "1");

    private static Task<List<UploadPictures.Picture>> From(byte[] data, string name) =>
        UploadPictures.FromAsync(new FormFile(new MemoryStream(data), 0, data.Length, "file", name), default);

    private static bool IsJpeg(UploadPictures.Picture p) => p.ContentType == "image/jpeg" && p.Data is [0xFF, 0xD8, 0xFF, ..];

    private static byte[] Zip(params (string Name, byte[] Data)[] files)
    {
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, true))
            foreach (var (name, data) in files)
                using (var s = zip.CreateEntry(name).Open()) s.Write(data);
        return buffer.ToArray();
    }

    [Fact]
    public async Task A_photo_is_looked_at_as_it_is()
    {
        var photo = await Photo();
        Assert.Equal(photo, Assert.Single(await From(photo, "a.JPG")).Data);
    }

    [Theory]
    [InlineData("a.mp4", "40", 15, 20)] // spread over the whole video, never more than the limit
    [InlineData("a.mov", "0.5", 1, 20)]
    [InlineData("a.webm", "6", 1, 20)]
    public async Task A_video_gives_stills(string name, string seconds, int atLeast, int atMost)
    {
        var video = await Make(name, "-i", $"testsrc2=size=320x240:rate=10:duration={seconds}", "-g", "10");
        var stills = await From(video, name);
        Assert.InRange(stills.Count, atLeast, atMost);
        Assert.All(stills, s => Assert.True(IsJpeg(s)));
    }

    [Theory]
    [InlineData("a.gif", "a.gif")]
    [InlineData("a.apng", "a.png")]
    public async Task Every_picture_of_a_moving_one_is_looked_at(string made, string sentAs) =>
        Assert.Equal(5, (await From(await Make(made, "-i", "testsrc2=size=320x240:rate=5:duration=1"), sentAs)).Count);

    [Fact]
    public async Task Documents_give_the_pictures_inside()
    {
        var photo = await Photo();
        Assert.Equal(photo, Assert.Single(await From(Zip(("word/document.xml", new byte[9000]), ("word/media/image1.bin", photo)), "a.docx")).Data);
        Assert.Empty(await From(Zip(("word/document.xml", new byte[9000])), "a.docx"));

        byte[] old = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, .. new byte[600], .. photo, .. new byte[600], .. await Photo("b.png"), .. new byte[100]];
        Assert.Equal(2, (await From(old, "a.doc")).Count);

        var pdf = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R 3 0 R]/Count 2>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>";
        var pages = await From(Encoding.ASCII.GetBytes(pdf), "a.pdf");
        Assert.Equal(2, pages.Count);
        Assert.All(pages, p => Assert.True(IsJpeg(p)));
    }

    [Fact]
    public async Task Sound_and_text_have_none()
    {
        Assert.Empty(await From("hello"u8.ToArray(), "a.txt"));
        Assert.Empty(await From("ID3"u8.ToArray(), "a.mp3"));
    }

    [Theory]
    [InlineData("a.pdf", "%PDF-1.4 nothing")]
    [InlineData("a.docx", "PK\u0003\u0004 nothing")]
    [InlineData("a.mp4", "0000ftypmp42 nothing")]
    public Task A_broken_file_says_so(string name, string content) =>
        Assert.ThrowsAsync<UploadPictures.UnreadableException>(() => From(Encoding.Latin1.GetBytes(content), name));

    private static async Task<byte[]?> Clean(byte[] data, string name) =>
        await UploadPictures.CleanAsync(new FormFile(new MemoryStream(data), 0, data.Length, "file", name), default);

    [Theory]
    [InlineData("a.jpg")]
    [InlineData("a.png")]
    [InlineData("a.webp")]
    [InlineData("a.gif")]
    public async Task A_clean_copy_leaves_hidden_bytes_behind(string name)
    {
        var photo = await Photo(name);
        var clean = (await Clean([.. photo, .. "<?php hidden ?>"u8], name))!;
        Assert.Equal(photo[..4], clean[..4]);
        Assert.Equal(-1, clean.AsSpan().IndexOf("hidden"u8));
        Assert.NotEmpty(await From(clean, name));
    }

    [Fact]
    public async Task A_clean_copy_stands_the_right_way_up_and_forgets_where_it_was_taken()
    {
        // An EXIF block: turned on its side (0x0112 = 6), and a maker's name.
        byte[] tiff = [.. "MM"u8, 0, 42, 0, 0, 0, 8, 0, 2, 0x01, 0x0F, 0, 2, 0, 0, 0, 4, .. "Abc"u8, 0, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
        byte[] exif = [0xFF, 0xE1, 0, (byte)(tiff.Length + 8), .. "Exif"u8, 0, 0, .. tiff];
        var photo = await Photo();
        var clean = (await Clean([.. photo[..2], .. exif, .. photo[2..]], "a.jpg"))!;
        Assert.Equal(-1, clean.AsSpan().IndexOf("Exif"u8));
        var size = clean.AsSpan(clean.AsSpan().IndexOf((byte[])[0xFF, 0xC0]) + 5, 4).ToArray(); // height, width
        Assert.Equal([640 >> 8, 640 & 255, 480 >> 8, 480 & 255], size.Select(b => (int)b));
    }

    [Fact]
    public async Task Only_pictures_get_a_clean_copy() => Assert.Null(await Clean("%PDF"u8.ToArray(), "a.pdf"));

    private class Answers(params HttpResponseMessage[] all) : HttpMessageHandler
    {
        public List<string> Asked { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Asked.Add($"{request.Headers.Authorization} {await request.Content!.ReadAsStringAsync(ct)}");
            return all[Asked.Count - 1];
        }
    }

    private static HttpResponseMessage Scores(double sexual, double violence, double graphic) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(FormattableString.Invariant($$$"""{"results":[{"flagged":true,"category_scores":{"sexual":{{{sexual}}},"violence":{{{violence}}},"violence/graphic":{{{graphic}}},"self-harm":0,"self-harm/intent":0,"self-harm/instructions":0}}]}""")),
    };

    private static OpenAiPictureCheck Check(HttpMessageHandler answers, params (string, string?)[] settings) =>
        new(new HttpClient(answers), new ConfigurationBuilder().AddInMemoryCollection(settings.ToDictionary(s => s.Item1, s => s.Item2)).Build());

    [Fact]
    public async Task The_service_is_asked_again_when_busy_and_our_limits_decide()
    {
        var busy = new HttpResponseMessage(HttpStatusCode.TooManyRequests);
        busy.Headers.RetryAfter = new(TimeSpan.Zero);
        var answers = new Answers(busy, Scores(0.1, 0.6, 0.1), Scores(0.9, 0, 0), Scores(0.1, 0, 0.6), Scores(0.3, 0, 0));
        var check = Check(answers, ("Moderation:ApiKey", "k"), ("OpenAI:ApiKey", "other"));
        Assert.Null(await check.FindAsync([1, 2, 3], "image/png", default));
        Assert.Contains("Bearer k ", answers.Asked[1]);
        Assert.Contains("data:image/png;base64,AQID", answers.Asked[1]);
        Assert.Equal("sexual", await check.FindAsync([1], "image/png", default));
        Assert.Equal("violence/graphic", await check.FindAsync([1], "image/png", default));
        Assert.Equal("sexual", await Check(new Answers(Scores(0.3, 0, 0)), ("Moderation:ApiKey", "k"), ("Moderation:Limits:sexual", "0.2")).FindAsync([1], "image/png", default));
    }

    [Fact]
    public async Task No_key_is_off_and_a_refused_key_is_an_error()
    {
        Assert.False(Check(new Answers()).Enabled);
        Assert.True(Check(new Answers(), ("OpenAI:ApiKey", "k")).Enabled);
        await Assert.ThrowsAsync<HttpRequestException>(() => Check(new Answers(new HttpResponseMessage(HttpStatusCode.Unauthorized)), ("Moderation:ApiKey", "k")).FindAsync([1], "image/png", default));
    }
}
