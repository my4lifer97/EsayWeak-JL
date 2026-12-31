using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// The mobile app's direct chat between a customer and an owner (CustomerAppChatController,
// OwnerAppChatController).
public class AppChatTests : IntegrationTestBase
{
    private record RegisterResponse(string? DevCode);

    private async Task<(string Id, string Token)> SeedOwner(string slug)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Chat Shop", email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var verify = await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code));
        var token = (await verify.Content.ReadFromJsonAsync<LoginResponse>())!.Token;
        using var db = Db();
        // The chat is off until the owner turns it on.
        await db.Businesses.Where(b => b.Slug == slug).ExecuteUpdateAsync(u => u.SetProperty(b => b.ChatbotInquiryEnabled, true));
        return (await db.Businesses.Where(b => b.Slug == slug).Select(b => b.Id).FirstAsync(), token);
    }

    private async Task<(HttpStatusCode Status, JsonElement Body)> Call(HttpMethod method, string url, string token, object? body = null)
    {
        var req = new HttpRequestMessage(method, url) { Content = body is null ? null : JsonContent.Create(body) };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var resp = await Client.SendAsync(req);
        var text = await resp.Content.ReadAsStringAsync();
        return (resp.StatusCode, text.StartsWith('{') || text.StartsWith('[') ? JsonDocument.Parse(text).RootElement : default);
    }

    private Task<(HttpStatusCode Status, JsonElement Body)> Get(string url, string token) => Call(HttpMethod.Get, url, token);
    private Task<(HttpStatusCode Status, JsonElement Body)> Post(string url, string token, object? body = null) => Call(HttpMethod.Post, url, token, body ?? new { });

    [Fact]
    public async Task CustomerWrites_OwnerAnswers_BothSeeItAndUnreadCountsFollow()
    {
        var (_, owner) = await SeedOwner("chat-one");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230001", "Dana", "Levi");

        Assert.Equal(0, (await Get("/api/customer/chats/chat-one/messages", customer.Token)).Body.GetProperty("messages").GetArrayLength());
        Assert.Equal(HttpStatusCode.OK, (await Post("/api/customer/chats/chat-one/messages", customer.Token, new { text = " Can I come later? " })).Status);

        Assert.Equal(1, (await Get("/api/admin/app-chats/unread-count", owner)).Body.GetProperty("count").GetInt32());
        var list = (await Get("/api/admin/app-chats", owner)).Body;
        Assert.Equal("Dana Levi", list[0].GetProperty("name").GetString());
        Assert.Equal("Can I come later?", list[0].GetProperty("lastText").GetString());

        // Answering reads what came before.
        Assert.Equal(HttpStatusCode.OK, (await Post($"/api/admin/app-chats/{customer.CustomerId}/messages", owner, new { text = "Sure" })).Status);
        Assert.Equal(0, (await Get("/api/admin/app-chats/unread-count", owner)).Body.GetProperty("count").GetInt32());

        Assert.Equal(1, (await Get("/api/customer/chats/unread-count", customer.Token)).Body.GetProperty("count").GetInt32());
        var messages = (await Get("/api/customer/chats/chat-one/messages", customer.Token)).Body.GetProperty("messages");
        Assert.Equal(["Can I come later?", "Sure"], messages.EnumerateArray().Select(m => m.GetProperty("text").GetString()));
        Assert.True(messages[1].GetProperty("fromOwner").GetBoolean());
        await Post("/api/customer/chats/chat-one/read", customer.Token);
        Assert.Equal(0, (await Get("/api/customer/chats/unread-count", customer.Token)).Body.GetProperty("count").GetInt32());
    }

    [Fact]
    public async Task ConversationsArePrivate_ToTheirCustomerAndBusiness()
    {
        var (_, owner) = await SeedOwner("chat-mine");
        var (_, otherOwner) = await SeedOwner("chat-other");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230002");
        var stranger = await LoginCustomerViaWhatsAppAsync("+972501230003");
        await Post("/api/customer/chats/chat-mine/messages", customer.Token, new { text = "secret" });

        Assert.Equal(0, (await Get("/api/admin/app-chats", otherOwner)).Body.GetArrayLength());
        Assert.Equal(HttpStatusCode.NotFound, (await Get($"/api/admin/app-chats/{customer.CustomerId}/messages", otherOwner)).Status);
        Assert.Equal(0, (await Get("/api/customer/chats/chat-mine/messages", stranger.Token)).Body.GetProperty("messages").GetArrayLength());
        // The owner can't write to an account that never contacted or booked with them.
        Assert.Equal(HttpStatusCode.NotFound, (await Post($"/api/admin/app-chats/{stranger.CustomerId}/messages", owner, new { text = "hi" })).Status);
        // Each side's token only works on its own endpoints.
        Assert.Equal(HttpStatusCode.Forbidden, (await Get("/api/admin/app-chats", customer.Token)).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await Get("/api/customer/chats", owner)).Status);
    }

    [Fact]
    public async Task OwnerWritesFirst_ToACustomerWhoBooked()
    {
        var (businessId, owner) = await SeedOwner("chat-booked");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230004");
        string rowId;
        using (var db = Db())
        {
            var row = new Customer { BusinessId = businessId, CustomerAccountId = customer.CustomerId, Name = "Known", FamilyName = "Here", Phone = customer.Phone };
            db.Customers.Add(row);
            await db.SaveChangesAsync();
            rowId = row.Id;
        }

        Assert.Equal(customer.CustomerId, (await Get($"/api/admin/app-chats/for-customer/{rowId}", owner)).Body.GetProperty("accountId").GetString());
        // Ready messages work before anyone has written; not for a phone this business doesn't know.
        var ready = "/api/admin/chats/system-message?kind=page&phone=";
        Assert.Equal(HttpStatusCode.OK, (await Get(ready + Uri.EscapeDataString(customer.Phone), owner)).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await Get(ready + Uri.EscapeDataString("+972501239999"), owner)).Status);

        Assert.Equal(HttpStatusCode.OK, (await Post($"/api/admin/app-chats/{customer.CustomerId}/messages", owner, new { text = "See you at 5" })).Status);
        var list = (await Get("/api/customer/chats", customer.Token)).Body;
        Assert.Equal("chat-booked", list[0].GetProperty("businessSlug").GetString());
        Assert.Equal(1, list[0].GetProperty("unread").GetInt32());
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("\u200B")]
    public async Task EmptyMessages_AreRefused(string text)
    {
        await SeedOwner("chat-empty");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230005");
        Assert.Equal(HttpStatusCode.BadRequest, (await Post("/api/customer/chats/chat-empty/messages", customer.Token, new { text })).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await Post("/api/customer/chats/no-such-shop/messages", customer.Token, new { text = "hi" })).Status);
    }

    [Fact]
    public async Task FloodingIsStopped()
    {
        await SeedOwner("chat-flood");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230006");
        for (var i = 0; i < 20; i++)
            Assert.Equal(HttpStatusCode.OK, (await Post("/api/customer/chats/chat-flood/messages", customer.Token, new { text = $"m{i}" })).Status);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Post("/api/customer/chats/chat-flood/messages", customer.Token, new { text = "one more" })).Status);
    }

    [Fact]
    public async Task OlderMessages_ArePaged()
    {
        var (businessId, _) = await SeedOwner("chat-pages");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230007");
        using (var db = Db())
        {
            var start = DateTime.UtcNow.AddHours(-1);
            for (var i = 0; i < AppChatService.PageSize + 3; i++)
                db.AppChatMessages.Add(new AppChatMessage { BusinessId = businessId, CustomerAccountId = customer.CustomerId, Text = $"m{i}", CreatedAt = start.AddSeconds(i) });
            await db.SaveChangesAsync();
        }

        var latest = (await Get("/api/customer/chats/chat-pages/messages", customer.Token)).Body;
        Assert.True(latest.GetProperty("hasOlder").GetBoolean());
        var first = latest.GetProperty("messages")[0];
        Assert.Equal("m3", first.GetProperty("text").GetString());

        var older = (await Get($"/api/customer/chats/chat-pages/messages?before={first.GetProperty("id").GetString()}", customer.Token)).Body;
        Assert.False(older.GetProperty("hasOlder").GetBoolean());
        Assert.Equal(["m0", "m1", "m2"], older.GetProperty("messages").EnumerateArray().Select(m => m.GetProperty("text").GetString()));
    }

    [Fact]
    public async Task Photos_AreSentAndOnlyOpenForThatChat_AndGoWithTheAccount()
    {
        var (_, owner) = await SeedOwner("chat-photo");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230008");
        var stranger = await LoginCustomerViaWhatsAppAsync("+972501230009");

        async Task<HttpStatusCode> Upload(byte[] bytes, string name)
        {
            var form = new MultipartFormDataContent { { new ByteArrayContent(bytes), "file", name } };
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/customer/chats/chat-photo/attachment") { Content = form };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", customer.Token);
            return (await Client.SendAsync(req)).StatusCode;
        }

        Assert.Equal(HttpStatusCode.BadRequest, await Upload("<html>"u8.ToArray(), "photo.png"));
        Assert.Equal(HttpStatusCode.OK, await Upload([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0], "photo.png"));

        var message = (await Get($"/api/admin/app-chats/{customer.CustomerId}/messages", owner)).Body.GetProperty("messages")[0];
        var id = message.GetProperty("attachment").GetProperty("id").GetString();
        Assert.Equal(HttpStatusCode.OK, (await Get($"/api/admin/app-chats/attachments/{id}", owner)).Status);
        Assert.Equal(HttpStatusCode.OK, (await Get($"/api/customer/chats/attachments/{id}", customer.Token)).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await Get($"/api/customer/chats/attachments/{id}", stranger.Token)).Status);

        Assert.Equal(HttpStatusCode.NoContent, (await Call(HttpMethod.Delete, "/api/customer/account", customer.Token)).Status);
        using var db = Db();
        Assert.False(await db.AppChatMessages.AnyAsync(m => m.CustomerAccountId == customer.CustomerId));
        Assert.False(await db.ChatAttachments.AnyAsync(a => a.Id == id));
    }

    [Theory]
    [InlineData("clip.mov", "\0\0\0\u0014ftypqt  ", "video/mp4")]
    [InlineData("voice.m4a", "\0\0\0\u0014ftypM4A ", "audio/mp4")]
    [InlineData("price list.txt", "haircut 50", "text/plain")]
    [InlineData("contact.vcf", "BEGIN:VCARD\nEND:VCARD", "text/vcard")]
    [InlineData("clip.mp4", "<html>not a video", null)]
    [InlineData("voice.m4a", "<html>", null)]
    [InlineData("contact.vcf", "<html>", null)]
    [InlineData("list.txt", "MZ\0\0", null)]
    [InlineData("page.html", "<html>", null)]
    [InlineData("app.exe", "MZ", null)]
    public async Task Files_OfTheKindsAChatTakes_ByTheirOwnBytes(string name, string content, string? type)
    {
        var (_, owner) = await SeedOwner("chat-kinds");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230031");
        await Post("/api/customer/chats/chat-kinds/messages", customer.Token, new { text = "Hi" });

        // Both sides send by the same rules.
        foreach (var (url, token) in new[] { ("/api/customer/chats/chat-kinds", customer.Token), ($"/api/admin/app-chats/{customer.CustomerId}", owner) })
        {
            var form = new MultipartFormDataContent { { new ByteArrayContent(System.Text.Encoding.Latin1.GetBytes(content)), "file", name } };
            var req = new HttpRequestMessage(HttpMethod.Post, $"{url}/attachment") { Content = form };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            Assert.Equal(type is null ? HttpStatusCode.BadRequest : HttpStatusCode.OK, (await Client.SendAsync(req)).StatusCode);
        }
        if (type is null) return;
        var sent = (await Get("/api/customer/chats/chat-kinds/messages", customer.Token)).Body.GetProperty("messages")[1].GetProperty("attachment");
        Assert.StartsWith(type, sent.GetProperty("contentType").GetString());
        Assert.Equal(content.Length, sent.GetProperty("size").GetInt64());
        Assert.StartsWith(type, (await Get("/api/admin/app-chats", owner)).Body[0].GetProperty("lastFileType").GetString());

        // A video plays in pieces: the phone asks for a part of it.
        var part = new HttpRequestMessage(HttpMethod.Get, $"/api/customer/chats/attachments/{sent.GetProperty("id").GetString()}");
        part.Headers.Authorization = new AuthenticationHeaderValue("Bearer", customer.Token);
        part.Headers.Range = new RangeHeaderValue(0, 1);
        var answer = await Client.SendAsync(part);
        Assert.Equal((HttpStatusCode.PartialContent, 2), (answer.StatusCode, (await answer.Content.ReadAsByteArrayAsync()).Length));
    }

    [Theory]
    [InlineData("", "video/mp4", "push.video")]
    [InlineData("", "application/pdf", "push.file")]
    [InlineData("look", "image/jpeg", null)]
    [InlineData("Dana\n+972501234567", "text/vcard", "push.contact")]
    [InlineData("https://maps.google.com/?q=32.08530,34.78180", null, "push.place")]
    [InlineData("https://maps.google.com/?q=cafe", null, null)]
    public void ANotification_SaysWhatWasSent(string text, string? type, string? key) => Assert.Equal(key, AppChatMedia.Word(text, type));

    [Fact]
    public async Task ReadyMessages_WorkForSomeoneWhoOnlyWroteInTheApp()
    {
        await SeedOwner("chat-ready");
        var (_, owner) = await SeedOwner("chat-ready-two");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230010");
        const string url = "/api/admin/chats/system-message?kind=page&phone=%2B972501230010";

        await Post("/api/customer/chats/chat-ready/messages", customer.Token, new { text = "Hi" });
        Assert.Equal(HttpStatusCode.NotFound, (await Get(url, owner)).Status);

        await Post("/api/customer/chats/chat-ready-two/messages", customer.Token, new { text = "Hi" });
        var (status, body) = await Get(url, owner);
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Contains("chat-ready-two", body.GetProperty("text").GetString());
    }

    private async Task<(string Customer, string Owner)> Talk(string slug, string accountId, string customer, string owner) => (
        (await Get($"/api/customer/chats/{slug}/messages", customer)).Body.GetProperty("talk").GetString()!,
        (await Get($"/api/admin/app-chats/{accountId}/messages", owner)).Body.GetProperty("talk").GetString()!);

    [Fact]
    public async Task ABlockedCustomer_CantWriteUntilUnblocked()
    {
        var (_, owner) = await SeedOwner("block-one");
        await SeedOwner("block-two");
        var c = await LoginCustomerViaWhatsAppAsync("+972501230020", "Dana", "Levi");
        const string mine = "/api/customer/chats/block-one";
        var theirs = $"/api/admin/app-chats/{c.CustomerId}";
        Assert.Equal(HttpStatusCode.OK, (await Post($"{mine}/messages", c.Token, new { text = "spam" })).Status);
        Assert.Equal(("open", "open"), await Talk("block-one", c.CustomerId, c.Token, owner));

        // Twice is as good as once.
        Assert.Equal(HttpStatusCode.OK, (await Post($"{theirs}/block", owner, new { blocked = true })).Status);
        Assert.Equal(HttpStatusCode.OK, (await Post($"{theirs}/block", owner, new { blocked = true })).Status);
        Assert.Equal(HttpStatusCode.Conflict, (await Post($"{mine}/messages", c.Token, new { text = "more" })).Status);
        Assert.Equal(HttpStatusCode.Conflict, (await Post($"{theirs}/messages", owner, new { text = "hi" })).Status);
        Assert.Equal(0, (await Get("/api/admin/app-chats/unread-count", owner)).Body.GetProperty("count").GetInt32());
        Assert.True((await Get("/api/admin/app-chats", owner)).Body[0].GetProperty("blocked").GetBoolean());
        Assert.True((await Get($"{theirs}/messages", owner)).Body.GetProperty("blocked").GetBoolean());

        // The customer sees only that they can't write, not why. Another business is not affected.
        var page = (await Get($"{mine}/messages", c.Token)).Body;
        Assert.Equal(("none", false, false), (page.GetProperty("talk").GetString(), page.GetProperty("mayAsk").GetBoolean(), page.GetProperty("blocked").GetBoolean()));
        Assert.Equal("none", (await Get("/api/customer/chats", c.Token)).Body[0].GetProperty("talk").GetString());
        Assert.Equal(HttpStatusCode.OK, (await Post("/api/customer/chats/block-two/messages", c.Token, new { text = "hi" })).Status);

        Assert.Equal(HttpStatusCode.OK, (await Post($"{theirs}/block", owner, new { blocked = false })).Status);
        Assert.Equal(HttpStatusCode.OK, (await Post($"{mine}/messages", c.Token, new { text = "sorry" })).Status);
    }

    [Fact]
    public async Task FollowersAndCustomers_AreListedWithWhoIsBlocked()
    {
        var (businessId, owner) = await SeedOwner("block-lists");
        var (_, otherOwner) = await SeedOwner("block-lists-two");
        var follower = await LoginCustomerViaWhatsAppAsync("+972501230021", "Dana", "Levi");
        var booked = await LoginCustomerViaWhatsAppAsync("+972501230022", "Noa", "Cohen");
        using (var db = Db())
        {
            db.Follows.Add(new Follow { BusinessId = businessId, CustomerAccountId = follower.CustomerId });
            db.Customers.Add(new Customer { BusinessId = businessId, CustomerAccountId = booked.CustomerId, Name = "Noa", FamilyName = "Cohen", Phone = booked.Phone });
            db.Customers.Add(new Customer { BusinessId = businessId, Name = "Phone", FamilyName = "Only", Phone = "+972501230029" });
            await db.SaveChangesAsync();
        }
        async Task<List<(string? Account, bool Blocked)>> Rows(string url, string token) => (await Get(url, token)).Body.EnumerateArray()
            .Select(x => (x.GetProperty("accountId").GetString(), x.GetProperty("blocked").GetBoolean())).OrderBy(x => x.Item1 is null).ToList();

        Assert.Equal([(follower.CustomerId, false)], await Rows("/api/admin/followers", owner));
        Assert.Empty(await Rows("/api/admin/followers", otherOwner));
        // Only someone this business has to do with.
        Assert.Equal(HttpStatusCode.NotFound, (await Post($"/api/admin/app-chats/{follower.CustomerId}/block", otherOwner, new { blocked = true })).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await Post($"/api/admin/app-chats/{follower.CustomerId}/block", follower.Token, new { blocked = true })).Status);

        foreach (var who in new[] { follower, booked })
            Assert.Equal(HttpStatusCode.OK, (await Post($"/api/admin/app-chats/{who.CustomerId}/block", owner, new { blocked = true })).Status);
        Assert.Equal([(follower.CustomerId, true)], await Rows("/api/admin/followers", owner));
        Assert.Equal([(booked.CustomerId, true), (null, false)], await Rows("/api/admin/customers", owner));

        // Someone who stopped following can still be unblocked, and a deleted account leaves nothing behind.
        using (var db = Db()) await db.Follows.ExecuteDeleteAsync();
        Assert.Equal(HttpStatusCode.OK, (await Post($"/api/admin/app-chats/{follower.CustomerId}/block", owner, new { blocked = false })).Status);
        Assert.Equal(HttpStatusCode.NoContent, (await Call(HttpMethod.Delete, "/api/customer/account", booked.Token)).Status);
        using (var db = Db()) Assert.Empty(db.AppChatBlocks);
    }

    [Fact]
    public async Task SwitchedOff_NobodyWrites_UntilItIsOnAgain()
    {
        var (_, owner) = await SeedOwner("talk-off");
        var c = await LoginCustomerViaWhatsAppAsync("+972501230025");
        await Post("/api/customer/chats/talk-off/messages", c.Token, new { text = "hi" });
        Assert.Equal(HttpStatusCode.OK, (await Call(HttpMethod.Patch, "/api/admin/settings", owner, new { chatbotInquiryEnabled = false })).Status);

        Assert.Equal(("none", "none"), await Talk("talk-off", c.CustomerId, c.Token, owner));
        Assert.Equal(HttpStatusCode.Conflict, (await Post("/api/customer/chats/talk-off/messages", c.Token, new { text = "still there?" })).Status);
        Assert.Equal(HttpStatusCode.Conflict, (await Post($"/api/admin/app-chats/{c.CustomerId}/messages", owner, new { text = "hi" })).Status);
        Assert.False((await Get("/api/customer/chats/talk-off/messages", c.Token)).Body.GetProperty("mayAsk").GetBoolean());
        Assert.False((await Client.GetFromJsonAsync<JsonElement>("/api/talk-off/info")).GetProperty("takesMessages").GetBoolean());

        await Call(HttpMethod.Patch, "/api/admin/settings", owner, new { chatbotInquiryEnabled = true });
        Assert.Equal(HttpStatusCode.OK, (await Post("/api/customer/chats/talk-off/messages", c.Token, new { text = "hi again" })).Status);
    }

    // From when the chat needed the owner's approval: such rows are still in the database.
    [Fact]
    public async Task OldRequestsToTalk_AreNeitherShownNorCounted()
    {
        var (businessId, owner) = await SeedOwner("talk-old");
        var c = await LoginCustomerViaWhatsAppAsync("+972501230026");
        using (var db = Db())
        {
            db.AppChatMessages.Add(new AppChatMessage { BusinessId = businessId, CustomerAccountId = c.CustomerId, Kind = "talkAsked" });
            db.AppChatMessages.Add(new AppChatMessage { BusinessId = businessId, CustomerAccountId = c.CustomerId, FromOwner = true, Kind = "talkOpened" });
            await db.SaveChangesAsync();
        }
        foreach (var (side, token) in new[] { ("/api/customer/chats", c.Token), ("/api/admin/app-chats", owner) })
        {
            Assert.Equal(0, (await Get($"{side}/unread-count", token)).Body.GetProperty("count").GetInt32());
            Assert.Equal(0, (await Get(side, token)).Body.GetArrayLength());
        }
        Assert.Equal(0, (await Get("/api/customer/chats/talk-old/messages", c.Token)).Body.GetProperty("messages").GetArrayLength());
        Assert.Equal(0, (await Get("/api/admin/app-notifications", owner)).Body.GetArrayLength());
    }

    [Fact]
    public async Task TheFirstMessage_IsEmailedToAnOwnerWhoWantsQuestionsByEmail_NotEveryOne()
    {
        await SeedOwner("talk-mail");
        var c = await LoginCustomerViaWhatsAppAsync("+972501230024", "Dana", "Levi");
        using (var db = Db())
        {
            var b = await db.Businesses.SingleAsync(b => b.Slug == "talk-mail");
            b.InquiryNotifyViaEmail = true;
            b.InquiryEmail = "desk@example.com";
            await db.SaveChangesAsync();
        }
        await Post("/api/customer/chats/talk-mail/messages", c.Token, new { text = "Are you open?" });
        await Post("/api/customer/chats/talk-mail/messages", c.Token, new { text = "Hello?" });
        var body = Assert.Single(Factory.OwnerEmail.Sent, m => m.Email == "desk@example.com").Body;
        Assert.Contains("Dana Levi", body);
        Assert.Contains("Are you open?", body);

        // After a quiet day it is news again.
        using (var db = Db()) await db.AppChatMessages.ExecuteUpdateAsync(u => u.SetProperty(m => m.CreatedAt, DateTime.UtcNow.AddHours(-25)));
        await Post("/api/customer/chats/talk-mail/messages", c.Token, new { text = "Me again" });
        Assert.Equal(2, Factory.OwnerEmail.Sent.Count(m => m.Email == "desk@example.com"));
    }

    // An owner in the app who asked for WhatsApp gets it too, on the number they chose.
    [Theory]
    [InlineData(null, "platform")]
    [InlineData("+972501239999", "own")]
    public async Task AMessage_ReachesTheOwnersPrivateWhatsApp(string? linked, string from)
    {
        var slug = $"talk-wa-{from}";
        var (businessId, _) = await SeedOwner(slug);
        var c = await LoginCustomerViaWhatsAppAsync(linked is null ? "+972501230027" : "+972501230028", "Dana", "Levi");
        using (var db = Db())
        {
            var b = await db.Businesses.SingleAsync(b => b.Id == businessId);
            (b.InquiryNotifyViaWhatsApp, b.InquiryWhatsAppNumber, b.WhatsAppNumber, b.AppSeenAt) = (true, "+972501238888", linked, DateTime.UtcNow);
            await db.SaveChangesAsync();
        }
        await Post($"/api/customer/chats/{slug}/messages", c.Token, new { text = "Hi" });
        var text = linked is null
            ? Assert.Single(Factory.WhatsAppBridge.Sent, m => m.ToPhone == "+972501238888" && m.BusinessId == PlatformWhatsApp.SessionId).Message
            : Assert.Single(Factory.WhatsAppSender.Sent, m => m.Phone == "+972501238888").Message;
        Assert.Contains("Dana Levi", text);
    }
}
