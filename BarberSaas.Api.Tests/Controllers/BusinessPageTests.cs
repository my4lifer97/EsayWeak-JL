using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using BarberSaas.Api.Controllers;
using BarberSaas.Api.Data;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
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

    private static MultipartFormDataContent Form(byte[] data, string name, string type, byte[]? cover = null, string? caption = null, byte[][]? more = null)
    {
        static ByteArrayContent Part(byte[] d, string t) => new(d) { Headers = { ContentType = new(t) } };
        var form = new MultipartFormDataContent { { Part(data, type), "file", name } };
        if (cover is not null) form.Add(Part(cover, "image/jpeg"), "cover", "cover.jpg");
        if (caption is not null) form.Add(new StringContent(caption), "caption");
        foreach (var m in more ?? []) form.Add(Part(m, "image/jpeg"), "more", m == Mov ? "m.mov" : "m.jpg");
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
    public async Task A_post_can_have_several_photos()
    {
        var token = await SeedShop("posts-many");
        byte[] Photo(byte n) => [.. Jpg, n];
        var made = await Send(HttpMethod.Post, "/api/admin/posts", token, Form(Photo(1), "a.jpg", "image/jpeg", caption: "Two looks", more: [Photo(2), Photo(3)]));
        Assert.Equal(HttpStatusCode.Created, made.StatusCode);

        var customer = (await LoginCustomerViaWhatsAppAsync("+972501250091")).Token;
        await Send(HttpMethod.Post, "/api/businesses/posts-many/follow", customer);
        var post = Assert.Single(await Read<List<PostDto>>("/api/businesses/posts-many/posts", customer));
        Assert.Equal(post.MoreUrls, Assert.Single(await Read<List<PostsController.FeedPostDto>>("/api/customer/feed?take=10", customer)).MoreUrls);
        // In the order they were sent.
        List<string> urls = [post.Url, .. post.MoreUrls!];
        Assert.Equal(3, urls.Count);
        for (var i = 0; i < 3; i++) Assert.Equal(i + 1, (await Client.GetByteArrayAsync(urls[i]))[^1]);

        // Changing the text leaves the photos; deleting the post removes all their files.
        Assert.Equal(post.MoreUrls, (await (await Send(HttpMethod.Patch, $"/api/admin/posts/{post.Id}", token, JsonContent.Create(new { caption = "Three" }))).Content.ReadFromJsonAsync<PostDto>())!.MoreUrls);
        using (var db = Db()) Assert.Equal(3 * Photo(0).Length, (await db.BusinessPosts.FirstAsync(p => p.Id == post.Id)).SizeBytes);
        await Send(HttpMethod.Delete, $"/api/admin/posts/{post.Id}", token);
        foreach (var url in urls) Assert.Equal(HttpStatusCode.NotFound, (await Client.GetAsync(url)).StatusCode);

        // Up to MaxFiles, and only photos and videos.
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, "/api/admin/posts", token, Form(Jpg, "a.jpg", "image/jpeg", more: [.. Enumerable.Repeat(Jpg, PostMedia.MaxFiles)]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, "/api/admin/posts", token, Form(Jpg, "a.jpg", "image/jpeg", more: [[1, 2, 3, 4, 5, 6, 7, 8, 9]]))).StatusCode);
        Assert.Empty(await Read<List<PostDto>>("/api/admin/posts", token));
    }

    [Fact]
    public async Task A_post_can_mix_photos_and_videos()
    {
        var token = await SeedShop("posts-mixed");
        foreach (var (first, name, type, other, video) in new[] { (Jpg, "a.jpg", "image/jpeg", Mov, false), (Mov, "b.mov", "video/quicktime", Jpg, true) })
        {
            var made = await Send(HttpMethod.Post, "/api/admin/posts", token, Form(first, name, type, more: [other]));
            Assert.Equal(HttpStatusCode.Created, made.StatusCode);
            var post = (await made.Content.ReadFromJsonAsync<PostDto>())!;
            Assert.Equal(video, post.IsVideo);
            Assert.EndsWith(video ? ".mp4" : ".jpg", post.Url);
            Assert.EndsWith(video ? ".jpg" : ".mp4", Assert.Single(post.MoreUrls!));
            Assert.Equal(other, await Client.GetByteArrayAsync(post.MoreUrls![0]));
        }
    }

    [Fact]
    public async Task Feed_has_the_new_posts_of_followed_businesses_only()
    {
        var mine = await SeedShop("feed-a");
        var other = await SeedShop("feed-b");
        foreach (var token in new[] { mine, other }) await Send(HttpMethod.Post, "/api/admin/posts", token, Form(Jpg, "a.jpg", "image/jpeg", caption: "News"));
        var customer = await LoginCustomerViaWhatsAppAsync("+972501250077", "Dana", "Levi");
        async Task<List<PostsController.FeedPostDto>> Feed() => (await (await Send(HttpMethod.Get, "/api/customer/feed", customer.Token)).Content.ReadFromJsonAsync<List<PostsController.FeedPostDto>>())!;
        Assert.Empty(await Feed());
        Assert.True((await Send(HttpMethod.Post, "/api/businesses/feed-a/follow", customer.Token)).IsSuccessStatusCode);
        Assert.Equal(("feed-a", "News"), Assert.Single(await Feed()) is var p ? (p.BusinessSlug, p.Caption) : default);
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Get, "/api/customer/feed", mine)).StatusCode);

        using var scope = Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.BusinessPosts.First(x => x.Business.Slug == "feed-a").CreatedAt = DateTime.UtcNow.AddDays(-61);
        db.SaveChanges();
        Assert.Empty(await Feed());
        foreach (var token in new[] { mine, other })
            foreach (var post in (await (await Send(HttpMethod.Get, "/api/admin/posts", token)).Content.ReadFromJsonAsync<List<PostDto>>())!)
                await Send(HttpMethod.Delete, $"/api/admin/posts/{post.Id}", token);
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

    [Fact]
    public async Task Feed_goes_on_with_older_posts_a_page_at_a_time()
    {
        var token = await SeedShop("feed-c");
        var customer = (await LoginCustomerViaWhatsAppAsync("+972501250078")).Token;
        await Send(HttpMethod.Post, "/api/businesses/feed-c/follow", customer);
        using (var db = Db())
        {
            var id = await db.Businesses.Where(b => b.Slug == "feed-c").Select(b => b.Id).FirstAsync();
            for (var i = 0; i < 5; i++) db.BusinessPosts.Add(new() { Id = $"feed-c{i}", BusinessId = id, Url = "/x.jpg", CreatedAt = DateTime.UtcNow.AddDays(-50 * i) });
            await db.SaveChangesAsync();
        }
        async Task<List<PostsController.FeedPostDto>> Page(string query) => (await (await Send(HttpMethod.Get, $"/api/customer/feed{query}", customer)).Content.ReadFromJsonAsync<List<PostsController.FeedPostDto>>())!;
        Assert.Equal(["feed-c0", "feed-c1"], (await Page("")).Select(p => p.Id));
        var seen = new List<string>();
        for (var page = await Page("?take=2"); page.Count > 0; page = await Page($"?take=2&before={Uri.EscapeDataString(page[^1].CreatedAt.ToString("O"))}")) seen.AddRange(page.Select(p => p.Id));
        Assert.Equal(["feed-c0", "feed-c1", "feed-c2", "feed-c3", "feed-c4"], seen);
    }

    private async Task<(string Owner, string Post)> SeedPost(string slug)
    {
        var owner = await SeedShop(slug);
        using var db = Db();
        var id = await db.Businesses.Where(b => b.Slug == slug).Select(b => b.Id).FirstAsync();
        db.BusinessPosts.Add(new() { Id = $"{slug}-1", BusinessId = id, Url = "/x.jpg" });
        await db.SaveChangesAsync();
        return (owner, $"{slug}-1");
    }
    private async Task<T> Read<T>(string url, string token) => (await (await Send(HttpMethod.Get, url, token)).Content.ReadFromJsonAsync<T>())!;
    private Task<HttpResponseMessage> Comment(string post, string token, string text) => Send(HttpMethod.Post, $"/api/customer/posts/{post}/comments", token, JsonContent.Create(new { text }));

    [Fact]
    public async Task A_like_counts_once_and_can_be_taken_back()
    {
        var (owner, post) = await SeedPost("like-a");
        var (dana, noa) = ((await LoginCustomerViaWhatsAppAsync("+972501250081")).Token, (await LoginCustomerViaWhatsAppAsync("+972501250082")).Token);
        Task<HttpResponseMessage> Like(string token, bool liked, string? id = null) => Send(HttpMethod.Post, $"/api/customer/posts/{id ?? post}/like", token, JsonContent.Create(new { liked }));
        await Like(dana, true);
        await Like(dana, true);
        await Like(noa, true);
        Assert.Equal((2, true), Assert.Single(await Read<List<PostDto>>("/api/businesses/like-a/posts", dana)) is var p ? (p.LikeCount, p.Liked) : default);
        await Like(dana, false);
        Assert.Equal((1, false), Assert.Single(await Read<List<PostDto>>("/api/businesses/like-a/posts", dana)) is var q ? (q.LikeCount, q.Liked) : default);
        Assert.Equal(1, Assert.Single(await Read<List<PostDto>>("/api/admin/posts", owner)).LikeCount);
        Assert.Equal(HttpStatusCode.NotFound, (await Like(dana, true, "nothing")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Like(owner, true)).StatusCode);
    }

    [Fact]
    public async Task Comments_are_written_answered_and_deleted()
    {
        var (owner, post) = await SeedPost("talk-a");
        var dana = (await LoginCustomerViaWhatsAppAsync("+972501250083", "Dana", "Levi")).Token;
        var noa = (await LoginCustomerViaWhatsAppAsync("+972501250084", "Noa", "Cohen")).Token;
        Assert.Equal(HttpStatusCode.Created, (await Comment(post, dana, "  Lovely  ")).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await Send(HttpMethod.Post, $"/api/admin/posts/{post}/comments", owner, JsonContent.Create(new { text = "Thanks" }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Comment(post, dana, "   ")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Comment(post, dana, new string('x', PostTalkController.MaxLength + 1))).StatusCode);

        // Anyone reads them, without the family name or the account behind it.
        var open = (await Client.GetFromJsonAsync<PostTalkController.CommentsDto>($"/api/posts/{post}/comments"))!;
        Assert.Equal([("talk-a", true, "Thanks"), ("Dana L.", false, "Lovely")], open.Items.Select(c => (c.Name, c.FromBusiness, c.Text)));
        Assert.All(open.Items, c => Assert.True(c.AccountId is null && !c.Mine));

        var hers = (await Read<PostTalkController.CommentsDto>($"/api/posts/{post}/comments", dana)).Items[1];
        Assert.True(hers.Mine);
        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Delete, $"/api/customer/comments/{hers.Id}", noa)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Delete, $"/api/admin/comments/{hers.Id}", await SeedShop("talk-b"))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Delete, $"/api/customer/comments/{hers.Id}", dana)).StatusCode);

        // The owner blocks someone from their comment: no more comments from them.
        await Comment(post, noa, "Bad words");
        var bad = (await Read<PostTalkController.CommentsDto>($"/api/admin/posts/{post}/comments", owner)).Items[0];
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Delete, $"/api/admin/comments/{bad.Id}", owner)).StatusCode);
        await Comment(post, noa, "Again");
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Post, $"/api/admin/app-chats/{bad.AccountId}/block", owner, JsonContent.Create(new { blocked = true }))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await Comment(post, noa, "And again")).StatusCode);
        Assert.Equal([true, false], (await Read<PostTalkController.CommentsDto>($"/api/admin/posts/{post}/comments", owner)).Items.Select(c => c.Blocked));
        // She doesn't follow, but is listed where the owner can let her back in.
        Assert.Equal((bad.AccountId, true), Assert.Single(await Read<List<OwnerAppChatController.FollowerDto>>("/api/admin/followers", owner)) is var f ? (f.AccountId, f.Blocked) : default);

        // Deleting an account takes its comments along.
        Assert.Equal(HttpStatusCode.NoContent, (await Send(HttpMethod.Delete, "/api/customer/account", noa)).StatusCode);
        Assert.Equal("Thanks", Assert.Single((await Read<PostTalkController.CommentsDto>($"/api/posts/{post}/comments", dana)).Items).Text);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Owner_closes_comments_for_one_post_or_for_all(bool all)
    {
        var (owner, post) = await SeedPost("shut");
        var dana = (await LoginCustomerViaWhatsAppAsync("+972501250085")).Token;
        await Comment(post, dana, "First");
        Task Open(bool open) => all ? Save(owner, new { postComments = open }) : Send(HttpMethod.Patch, $"/api/admin/posts/{post}", owner, JsonContent.Create(new { commentsOpen = open }));
        await Open(false);
        Assert.Equal(HttpStatusCode.Conflict, (await Comment(post, dana, "Second")).StatusCode);
        var shut = await Read<PostTalkController.CommentsDto>($"/api/posts/{post}/comments", dana);
        Assert.True(!shut.Open && shut.Items.Count == 0);
        Assert.Equal((0, false), Assert.Single(await Read<List<PostDto>>("/api/businesses/shut/posts", dana)) is var p ? (p.CommentCount, p.CommentsOpen) : default);
        // The owner still has them, and sees which of the two switches is off.
        Assert.Single((await Read<PostTalkController.CommentsDto>($"/api/admin/posts/{post}/comments", owner)).Items);
        Assert.Equal(all, Assert.Single(await Read<List<PostDto>>("/api/admin/posts", owner)).CommentsOpen);
        Assert.Equal(!all, (await Read<SettingsDto>("/api/admin/settings", owner)).PostComments);

        // Another setting saved leaves it as it is.
        await Save(owner, new { description = "Hi" });
        Assert.Equal(!all, (await Read<SettingsDto>("/api/admin/settings", owner)).PostComments);
        await Open(true);
        Assert.Equal("First", Assert.Single((await Read<PostTalkController.CommentsDto>($"/api/posts/{post}/comments", dana)).Items).Text);
    }

    [Fact]
    public async Task Comments_come_in_pages_and_have_an_hourly_limit()
    {
        var (_, post) = await SeedPost("many");
        var login = await LoginCustomerViaWhatsAppAsync("+972501250086");
        using (var db = Db())
        {
            var account = await db.CustomerAccounts.Where(a => a.Phone == "+972501250086").Select(a => a.Id).FirstAsync();
            for (var i = 0; i < PostTalkController.Page + 5; i++) db.PostComments.Add(new() { PostId = post, CustomerAccountId = account, Text = $"{i}", CreatedAt = DateTime.UtcNow.AddMinutes(-i) });
            await db.SaveChangesAsync();
        }
        var first = (await Client.GetFromJsonAsync<PostTalkController.CommentsDto>($"/api/posts/{post}/comments"))!;
        Assert.True(first.HasMore);
        var rest = (await Client.GetFromJsonAsync<PostTalkController.CommentsDto>($"/api/posts/{post}/comments?before={Uri.EscapeDataString(first.Items[^1].CreatedAt.ToString("O"))}"))!;
        Assert.False(rest.HasMore);
        Assert.Equal(Enumerable.Range(0, PostTalkController.Page + 5).Select(i => $"{i}"), first.Items.Concat(rest.Items).Select(c => c.Text));
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Comment(post, login.Token, "One more")).StatusCode);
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

    [Fact]
    public async Task Map_shows_what_is_in_view_and_finds_by_name_everywhere()
    {
        await Save(await SeedShop("in-haifa"), new { city = "חיפה" });
        await Save(await SeedShop("on-point"), new { city = "Haifa", latitude = 32.81, longitude = 35.0 });
        await Save(await SeedShop("in-eilat"), new { city = "Eilat" });
        await Save(await SeedShop("no-place"), new { city = "Nowhere" });
        await Save(await SeedShop("hidden-map"), new { city = "Haifa", isListed = false });
        async Task<MapAnswerDto> Ask(MapRequest r) => (await (await Client.PostAsJsonAsync("/api/businesses/map", r)).Content.ReadFromJsonAsync<MapAnswerDto>())!;

        var view = await Ask(new MapRequest(32.81, 35.0, 20));
        Assert.Equal(["on-point", "in-haifa"], view.Items.Select(i => i.Business.Slug));
        Assert.Equal([false, true], view.Items.Select(i => i.Approximate));
        Assert.All(view.Items, i => Assert.Null(i.Km));
        Assert.Null(view.Here);

        var far = await Ask(new MapRequest(32.81, 35.0, 20, 32.81, 35.0, Query: "in-", Lang: "HE"));
        Assert.Equal(["in-haifa", "in-eilat"], far.Items.Select(i => i.Business.Slug).Where(s => s.StartsWith("in-")));
        Assert.InRange(far.Items.Single(i => i.Business.Slug == "in-eilat").Km!.Value, 300, 420);
        Assert.Equal("חיפה", far.Here!.Name);

        // The same words inside one part of the map only; closest to the customer first, not to the middle.
        Assert.Equal(["in-haifa"], (await Ask(new MapRequest(32.81, 35.0, 20, Query: "in-", InView: true))).Items.Select(i => i.Business.Slug).Where(s => s.StartsWith("in-")));
        Assert.Equal("in-haifa", (await Ask(new MapRequest(32.81, 35.0, 20, 32.78, 34.98))).Items[0].Business.Slug);
        Assert.Null((await Ask(new MapRequest(32, 35, 20, Query: "no-place"))).Items.Single().Lat);
        // A kind of business is looked for everywhere: one whose place is not known is last, not missing.
        Assert.Equal("no-place", (await Ask(new MapRequest(32.81, 35.0, 20_000))).Items[^1].Business.Slug);
        var typed = await Ask(new MapRequest(32, 35, 20, Query: "حيف", Lang: "AR"));
        Assert.Equal("حيفا", typed.Places.Single().Name);
        Assert.Equal(2, typed.Items.Count);
        // One town, however its name is written, on the map and in the list.
        Assert.Equal(2, (await Ask(new MapRequest(32, 35, 1, City: "haifa"))).Items.Count);
        Assert.Contains("\"total\":2", await Client.GetStringAsync("/api/businesses/search?city=Haifa"));
        Assert.Empty((await Ask(new MapRequest(32, 35, 20000, Mine: true))).Items);
        Assert.Equal(HttpStatusCode.BadRequest, (await Client.PostAsJsonAsync("/api/businesses/map", new MapRequest(200, 0, 5))).StatusCode);
    }

    [Theory]
    [InlineData("https://maps.google.com/?q=32.5,35.25", 32.5, 35.25)]
    [InlineData("https://maps.apple.com/?ll=32.5%2C35.25&q=Shop", 32.5, 35.25)]
    [InlineData("https://waze.com/ul?ll=32.5,35.25&navigate=yes", 32.5, 35.25)]
    [InlineData("https://maps.app.goo.gl/abc", null, null)]
    public void Reads_the_point_in_a_map_link(string url, double? lat, double? lng) =>
        Assert.Equal(lat is null ? null : (lat.Value, lng!.Value), PlaceFinder.FromMapUrl(url));
}
