using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// The business's page in the app: posts, the contact buttons, and "places near you".
public class BusinessPageTests : IntegrationTestBase
{
    private record RegisterResponse(string? DevCode);

    private async Task<string> SeedShop(string slug)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest(slug, email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        return (await (await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code))).Content.ReadFromJsonAsync<LoginResponse>())!.Token;
    }

    private Task<HttpResponseMessage> Send(HttpMethod method, string url, string token, HttpContent? body = null)
    {
        var req = new HttpRequestMessage(method, url) { Content = body };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return Client.SendAsync(req);
    }

    private Task<HttpResponseMessage> Save(string token, object settings) => Send(HttpMethod.Patch, "/api/admin/settings", token, JsonContent.Create(settings));

    private static readonly byte[] Jpg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    private static readonly byte[] Mov = [0, 0, 0, 20, .. "ftypqt  "u8, 0, 0, 0, 0];

    private static MultipartFormDataContent Form(byte[] data, string name, string type, byte[]? cover = null, string? caption = null)
    {
        static ByteArrayContent Part(byte[] d, string t) => new(d) { Headers = { ContentType = new(t) } };
        var form = new MultipartFormDataContent { { Part(data, type), "file", name } };
        if (cover is not null) form.Add(Part(cover, "image/jpeg"), "cover", "cover.jpg");
        if (caption is not null) form.Add(new StringContent(caption), "caption");
        return form;
    }

    private async Task<PublicBusinessDto> Info(string slug) => (await Client.GetFromJsonAsync<PublicBusinessDto>($"/api/{slug}/info"))!;

    [Fact]
    public async Task Owner_shares_a_photo_and_a_video_and_removes_one()
    {
        var token = await SeedShop("posts-a");
        var photo = await Send(HttpMethod.Post, "/api/admin/posts", token, Form(Jpg, "a.jpg", "image/jpeg", caption: "  New look  "));
        Assert.Equal(HttpStatusCode.Created, photo.StatusCode);
        // An iPhone's MOV is served as MP4, or browsers refuse to play it.
        var video = (await (await Send(HttpMethod.Post, "/api/admin/posts", token, Form(Mov, "b.MOV", "video/quicktime", Jpg))).Content.ReadFromJsonAsync<PostDto>())!;
        Assert.True(video.IsVideo);
        Assert.EndsWith(".mp4", video.Url);

        var posts = (await Client.GetFromJsonAsync<List<PostDto>>("/api/businesses/posts-a/posts"))!;
        Assert.Equal([video.Id, (await photo.Content.ReadFromJsonAsync<PostDto>())!.Id], posts.Select(p => p.Id));
        Assert.Equal("New look", posts[1].Caption);
        Assert.Equal(2, (await Info("posts-a")).PostCount);

        // Players ask for a part of the file at a time.
        var part = new HttpRequestMessage(HttpMethod.Get, video.Url) { Headers = { Range = new(0, 3) } };
        Assert.Equal(HttpStatusCode.PartialContent, (await Client.SendAsync(part)).StatusCode);

        // Another owner can't remove it.
        var other = await SeedShop("posts-b");
        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Delete, $"/api/admin/posts/{video.Id}", other)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Delete, $"/api/admin/posts/{video.Id}", token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Client.GetAsync(video.Url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Client.GetAsync(video.CoverUrl)).StatusCode);
        await Send(HttpMethod.Delete, $"/api/admin/posts/{posts[1].Id}", token);
    }

    [Fact]
    public async Task Owner_changes_the_text_and_pins_up_to_three()
    {
        var token = await SeedShop("posts-pin");
        var ids = new List<string>();
        for (var i = 0; i < 4; i++)
            ids.Add((await (await Send(HttpMethod.Post, "/api/admin/posts", token, Form(Jpg, "a.jpg", "image/jpeg", caption: $"no {i}"))).Content.ReadFromJsonAsync<PostDto>())!.Id);
        Task<HttpResponseMessage> Change(string id, object body, string? by = null) => Send(HttpMethod.Patch, $"/api/admin/posts/{id}", by ?? token, JsonContent.Create(body));

        Assert.Equal(HttpStatusCode.OK, (await Change(ids[0], new { pinned = true })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Change(ids[1], new { pinned = true, caption = "" })).StatusCode);
        var posts = (await Client.GetFromJsonAsync<List<PostDto>>("/api/businesses/posts-pin/posts"))!;
        Assert.Equal([ids[1], ids[0], ids[3], ids[2]], posts.Select(p => p.Id));
        Assert.Equal([true, true, false, false], posts.Select(p => p.Pinned));
        Assert.Null(posts[0].Caption);
        Assert.Equal("no 0", posts[1].Caption);

        await Change(ids[2], new { pinned = true });
        Assert.Equal(HttpStatusCode.BadRequest, (await Change(ids[3], new { pinned = true })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Change(ids[0], new { pinned = false })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Change(ids[3], new { pinned = true })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Change(ids[0], new { caption = "mine" }, await SeedShop("posts-pin2"))).StatusCode);
        foreach (var id in ids) await Send(HttpMethod.Delete, $"/api/admin/posts/{id}", token);
    }

    [Theory]
    [InlineData("page.mp4", "video/mp4")]
    [InlineData("page.jpg", "image/jpeg")]
    [InlineData("page.html", "text/html")]
    public async Task Only_real_photos_and_videos_are_taken(string name, string type)
    {
        var token = await SeedShop("posts-c");
        var resp = await Send(HttpMethod.Post, "/api/admin/posts", token, Form("<html><script>"u8.ToArray(), name, type));
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Contains(PostMedia.Error, await resp.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task A_full_page_takes_no_more()
    {
        var token = await SeedShop("posts-d");
        using (var db = Db())
        {
            var id = await db.Businesses.Where(b => b.Slug == "posts-d").Select(b => b.Id).FirstAsync();
            db.BusinessPosts.Add(new() { BusinessId = id, Url = "/x.mp4", IsVideo = true, SizeBytes = PostMedia.MaxBytesPerBusiness });
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, "/api/admin/posts", token, Form(Jpg, "a.jpg", "image/jpeg"))).StatusCode);
    }

    [Theory]
    [InlineData("@happy.paws", "happy.paws")]
    [InlineData("https://www.instagram.com/happy_paws/?hl=he", "happy_paws")]
    [InlineData("instagram.com/happy", "happy")]
    [InlineData("happy paws", null)]
    [InlineData("https://evil.example/x", null)]
    [InlineData("https://www.instagram.com/p/AbC123/", null)]
    public async Task Instagram_is_kept_as_the_name(string written, string? kept)
    {
        var token = await SeedShop("insta");
        var resp = await Save(token, new { instagram = written });
        Assert.Equal(kept is null ? HttpStatusCode.BadRequest : HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal(kept, (await Info("insta")).Instagram);
    }

    [Fact]
    public async Task Whatsapp_button_shows_only_the_number_the_owner_chose()
    {
        var token = await SeedShop("wa-shop");
        await Save(token, new { phone = "0501112233" });
        Assert.Null((await Info("wa-shop")).PublicWhatsApp);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(token, new { publicWhatsApp = "abc" })).StatusCode);
        await Save(token, new { publicWhatsApp = "050-444 5566" });
        Assert.Equal("+972504445566", (await Info("wa-shop")).PublicWhatsApp);
        // The website's form doesn't send it, and must not clear it.
        await Save(token, new { name = "Wa" });
        Assert.NotNull((await Info("wa-shop")).PublicWhatsApp);
    }

    [Fact]
    public async Task Near_lists_the_closest_first()
    {
        await Save(await SeedShop("near-city"), new { city = "חיפה" });
        await Save(await SeedShop("near-point"), new { city = "Eilat", latitude = 32.80, longitude = 35.0 });
        await Save(await SeedShop("near-link"), new { mapUrl = "https://www.google.com/maps/place/X/@32.9,35.1,17z/data=!3d32.83!4d35.08" });
        await Save(await SeedShop("far"), new { city = "Tel-Aviv" });
        await Save(await SeedShop("hidden"), new { city = "Haifa", isListed = false });
        await Save(await SeedShop("unknown"), new { city = "Nowhere" });

        var near = (await (await Client.PostAsJsonAsync("/api/businesses/near", new NearRequest(32.80, 35.0))).Content.ReadFromJsonAsync<List<NearBusinessDto>>())!;
        Assert.Equal(["near-point", "near-city", "near-link"], near.Select(n => n.Business.Slug));
        Assert.Equal([false, true, false], near.Select(n => n.Approximate));
        Assert.Equal(0, near[0].Km);
        Assert.InRange(near[2].Km, 7, 9);
        Assert.Equal(HttpStatusCode.BadRequest, (await Client.PostAsJsonAsync("/api/businesses/near", new NearRequest(200, 0))).StatusCode);
    }

    [Theory]
    [InlineData("https://maps.google.com/?q=32.5,35.25", 32.5, 35.25)]
    [InlineData("https://maps.apple.com/?ll=32.5%2C35.25&q=Shop", 32.5, 35.25)]
    [InlineData("https://waze.com/ul?ll=32.5,35.25&navigate=yes", 32.5, 35.25)]
    [InlineData("https://maps.app.goo.gl/abc", null, null)]
    public void Reads_the_point_in_a_map_link(string url, double? lat, double? lng) =>
        Assert.Equal(lat is null ? null : (lat.Value, lng!.Value), PlaceFinder.FromMapUrl(url));
}
