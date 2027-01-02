using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Reflection;
using System.Text.Json;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// Nothing sexual or violent gets in, through any upload.
public class UploadScanTests : IntegrationTestBase
{
    private record RegisterResponse(string? DevCode);
    private static readonly byte[] Jpg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

    private async Task<HttpResponseMessage> Upload(string url, string? token, int more = 0, string? lang = null, byte[]? data = null, string name = "a.jpg", string type = "image/jpeg", HttpClient? client = null)
    {
        static ByteArrayContent Photo() => new(Jpg) { Headers = { ContentType = new("image/jpeg") } };
        var form = new MultipartFormDataContent { { new ByteArrayContent(data ?? Jpg) { Headers = { ContentType = new(type) } }, "file", name } };
        for (var i = 0; i < more; i++) form.Add(Photo(), "more", "b.jpg");
        var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = form };
        if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (lang is not null) request.Headers.Add("X-Lang", lang);
        return await (client ?? Client).SendAsync(request);
    }

    private static async Task<string?> Error(HttpResponseMessage r) => (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString();

    private async Task<(string Token, string BusinessId, string ItemId)> Shop(string slug)
    {
        var email = $"{slug}@example.com";
        var code = (await (await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest(slug, email, "password123", slug, AcceptedTerms: true))).Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var token = (await (await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code))).Content.ReadFromJsonAsync<LoginResponse>())!.Token;
        using var db = Db();
        var business = await db.Businesses.FirstAsync(b => b.Slug == slug);
        business.ChatbotInquiryEnabled = true;
        var item = new Item { BusinessId = business.Id, NameEn = "Cut", NameAr = "Cut", NameHe = "Cut", DurationMinutes = 30, Price = 50 };
        db.Items.Add(item);
        await db.SaveChangesAsync();
        return (token, business.Id, item.Id);
    }

    [Fact]
    public async Task Every_upload_is_checked_and_a_bad_one_is_refused()
    {
        var (owner, _, item) = await Shop("scan-all");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501260001");
        var admin = (await (await Client.PostAsJsonAsync("/api/platform-admin/bootstrap", new PlatformAdminBootstrapRequest("scan-admin@example.com", "password123", "Admin"))).Content.ReadFromJsonAsync<PlatformAdminLoginResponse>())!.Token;
        // The owner can write first only to someone who has written.
        var hello = new HttpRequestMessage(HttpMethod.Post, "/api/customer/chats/scan-all/messages") { Content = JsonContent.Create(new { text = "Hi" }) };
        hello.Headers.Authorization = new AuthenticationHeaderValue("Bearer", customer.Token);
        Assert.Equal(HttpStatusCode.OK, (await Client.SendAsync(hello)).StatusCode);

        (string Url, string? Token)[] uploads =
        [
            ("/api/admin/settings/logo", owner), ("/api/admin/settings/cover", owner), ($"/api/admin/items/{item}/photo", owner),
            ($"/api/admin/items/{item}/gallery", owner), ("/api/admin/posts", owner), ("/api/platform-admin/ready-pictures", admin),
            ("/api/scan-all/appointments/photo", null), ("/api/customer/chats/scan-all/attachment", customer.Token),
            ($"/api/admin/app-chats/{customer.CustomerId}/attachment", owner),
        ];
        // And the website's Chats page (ChatsTests.SendFile_IsChecked). A new upload makes this fail until it is added here.
        var inCode = typeof(UploadScan).Assembly.GetTypes().Where(t => t.IsSubclassOf(typeof(ControllerBase)))
            .SelectMany(t => t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly))
            .Count(m => m.GetParameters().Any(p => p.ParameterType == typeof(IFormFile)));
        Assert.Equal(uploads.Length + 1, inCode);

        Factory.Pictures.Enabled = true;
        foreach (var (url, token) in uploads)
        {
            var before = Factory.Pictures.Seen.Count;
            Factory.Pictures.Finds = "sexual";
            var refused = await Upload(url, token);
            Assert.True(refused.StatusCode == HttpStatusCode.BadRequest, $"{url}: {refused.StatusCode}");
            Assert.Equal(UploadScan.Refused, await Error(refused));
            Assert.Equal(before + 1, Factory.Pictures.Seen.Count);

            Factory.Pictures.Finds = null;
            var fine = await Upload(url, token);
            Assert.True(fine.IsSuccessStatusCode, $"{url}: {fine.StatusCode}");
        }
        // Only the good ones were kept.
        using var db = Db();
        Assert.Equal(1, await db.BusinessPosts.CountAsync());
        Assert.Equal(1, await db.ItemGalleryPhotos.CountAsync());
        Assert.Equal(1, await db.ReadyPictures.CountAsync());
        Assert.Equal(2, await db.ChatAttachments.CountAsync());
    }

    [Fact]
    public async Task All_photos_of_a_post_are_checked_and_an_outage_lets_nothing_in()
    {
        var (owner, _, _) = await Shop("scan-post");
        Factory.Pictures.Enabled = true;
        Assert.Equal(HttpStatusCode.Created, (await Upload("/api/admin/posts", owner, more: 3)).StatusCode);
        Assert.Equal(4, Factory.Pictures.Seen.Count);

        Factory.Pictures.Finds = "sexual";
        Assert.Equal("אי אפשר להעלות את זה: נראה שיש בזה תוכן מיני או אלים.", await Error(await Upload("/api/admin/posts", owner, lang: "HE")));

        Factory.Pictures.Throws = new HttpRequestException("down");
        var outage = await Upload("/api/admin/posts", owner);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, outage.StatusCode);
        Assert.Equal(UploadScan.NotNow, await Error(outage));
        using var db = Db();
        Assert.Equal(1, await db.BusinessPosts.CountAsync());
    }

    [Fact]
    public async Task A_virus_in_a_document_is_refused()
    {
        var (owner, _, _) = await Shop("scan-virus");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501260002");
        Factory.Viruses.Enabled = true;
        Factory.Viruses.Finds = "Win.Test";
        const string chat = "/api/customer/chats/scan-virus/attachment";
        Assert.Equal(UploadScan.Dangerous, await Error(await Upload(chat, customer.Token, data: "%PDF-1.4"u8.ToArray(), name: "a.pdf", type: "application/pdf")));
        // Pictures get a clean copy instead, and a voice message doesn't wait for the scan.
        Assert.Equal(HttpStatusCode.OK, (await Upload(chat, customer.Token)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Upload(chat, customer.Token, data: "ID3"u8.ToArray(), name: "a.mp3", type: "audio/mpeg")).StatusCode);
        Assert.Equal(["a.pdf"], Factory.Viruses.Scanned);
    }

    [Fact]
    public async Task What_was_hidden_in_a_photo_is_not_saved()
    {
        var (owner, _, _) = await Shop("scan-clean");
        using var cleaning = Factory.WithWebHostBuilder(b => b.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?> { ["Uploads:CleanPictures"] = "true" })));
        var client = cleaning.CreateClient();
        byte[] photo = [.. await Services.UploadPicturesTests.Photo(), .. "<script>hidden</script>"u8];
        var saved = await Upload("/api/admin/posts", owner, data: photo, client: client);
        Assert.Equal(HttpStatusCode.Created, saved.StatusCode);
        var back = await client.GetByteArrayAsync((await saved.Content.ReadFromJsonAsync<PostDto>())!.Url);
        Assert.True(back is [0xFF, 0xD8, 0xFF, ..]);
        Assert.Equal(-1, back.AsSpan().IndexOf("hidden"u8));
        // Not really a photo: only its first bytes are.
        Assert.Equal(UploadScan.Unreadable, await Error(await Upload("/api/admin/posts", owner, client: client)));
    }
}
