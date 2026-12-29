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
        // Talking is off until the owner turns it on.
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

    // The request and the approval, straight in the database.
    private async Task OpenTalk(string slug, string accountId)
    {
        using var db = Db();
        var businessId = await db.Businesses.Where(b => b.Slug == slug).Select(b => b.Id).FirstAsync();
        db.AppChatTalks.Add(new AppChatTalk { BusinessId = businessId, CustomerAccountId = accountId, OpenUntil = DateTime.UtcNow.AddHours(1) });
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task CustomerWrites_OwnerAnswers_BothSeeItAndUnreadCountsFollow()
    {
        var (_, owner) = await SeedOwner("chat-one");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230001", "Dana", "Levi");
        await OpenTalk("chat-one", customer.CustomerId);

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
        await OpenTalk("chat-mine", customer.CustomerId);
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
    public async Task OwnerWritesInAnOpenChat_WithACustomerWhoBooked()
    {
        var (businessId, owner) = await SeedOwner("chat-booked");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230004");
        await OpenTalk("chat-booked", customer.CustomerId);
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
        await OpenTalk("chat-empty", customer.CustomerId);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post("/api/customer/chats/chat-empty/messages", customer.Token, new { text })).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await Post("/api/customer/chats/no-such-shop/messages", customer.Token, new { text = "hi" })).Status);
    }

    [Fact]
    public async Task FloodingIsStopped()
    {
        await SeedOwner("chat-flood");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230006");
        await OpenTalk("chat-flood", customer.CustomerId);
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
        await OpenTalk("chat-photo", customer.CustomerId);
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

    [Fact]
    public async Task ReadyMessages_WorkForSomeoneWhoOnlyWroteInTheApp()
    {
        await SeedOwner("chat-ready");
        var (_, owner) = await SeedOwner("chat-ready-two");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501230010");
        await OpenTalk("chat-ready", customer.CustomerId);
        await OpenTalk("chat-ready-two", customer.CustomerId);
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

    private async Task<string> LastKind(string url, string token) =>
        (await Get(url, token)).Body.GetProperty("messages").EnumerateArray().Last().GetProperty("notice").GetProperty("kind").GetString()!;

    [Fact]
    public async Task NobodyWrites_UntilTheCustomerAsksAndTheOwnerApproves()
    {
        var (_, owner) = await SeedOwner("talk-ask");
        var c = await LoginCustomerViaWhatsAppAsync("+972501230020", "Dana", "Levi");
        const string mine = "/api/customer/chats/talk-ask";
        var theirs = $"/api/admin/app-chats/{c.CustomerId}";

        Assert.Equal(HttpStatusCode.Conflict, (await Post($"{mine}/messages", c.Token, new { text = "hi" })).Status);
        // Nothing to approve yet, and an owner can't open a chat with a stranger.
        Assert.Equal(HttpStatusCode.Conflict, (await Post($"{theirs}/talk", owner, new { approve = true })).Status);

        Assert.Equal(HttpStatusCode.OK, (await Post($"{mine}/talk", c.Token)).Status);
        Assert.Equal(HttpStatusCode.OK, (await Post($"{mine}/talk", c.Token)).Status);
        Assert.Equal(("asked", "asked"), await Talk("talk-ask", c.CustomerId, c.Token, owner));
        var asked = Assert.Single((await Get($"{theirs}/messages", owner)).Body.GetProperty("messages").EnumerateArray());
        Assert.Contains("Dana Levi", asked.GetProperty("text").GetString());
        Assert.Equal(1, (await Get("/api/admin/app-chats/unread-count", owner)).Body.GetProperty("count").GetInt32());
        Assert.Equal("asked", (await Get("/api/admin/app-chats", owner)).Body[0].GetProperty("talk").GetString());

        // Waiting isn't talking, for either side.
        Assert.Equal(HttpStatusCode.Conflict, (await Post($"{mine}/messages", c.Token, new { text = "hi" })).Status);
        Assert.Equal(HttpStatusCode.Conflict, (await Post($"{theirs}/messages", owner, new { text = "hi" })).Status);

        Assert.Equal(HttpStatusCode.OK, (await Post($"{theirs}/talk", owner, new { approve = true })).Status);
        Assert.Equal(HttpStatusCode.Conflict, (await Post($"{theirs}/talk", owner, new { approve = false })).Status);
        Assert.Equal(("open", "open"), await Talk("talk-ask", c.CustomerId, c.Token, owner));
        Assert.Equal(1, (await Get("/api/customer/chats/unread-count", c.Token)).Body.GetProperty("count").GetInt32());
        Assert.Equal(HttpStatusCode.OK, (await Post($"{mine}/messages", c.Token, new { text = "hi" })).Status);
        Assert.Equal(HttpStatusCode.OK, (await Post($"{theirs}/messages", owner, new { text = "hello" })).Status);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task FinishingClosesTheChat_AndTheCustomerCanAskAgain(bool withServices)
    {
        var (businessId, owner) = await SeedOwner("talk-end");
        var c = await LoginCustomerViaWhatsAppAsync("+972501230021");
        using (var db = Db())
        {
            db.Items.Add(new Item { BusinessId = businessId, NameEn = "Haircut", NameAr = "قص", NameHe = "תספורת", DurationMinutes = 30, IsBookable = true, IsActive = true });
            await db.SaveChangesAsync();
        }
        await OpenTalk("talk-end", c.CustomerId);
        await Post("/api/customer/chats/talk-end/messages", c.Token, new { text = "hi" });

        Assert.Equal(HttpStatusCode.OK, (await Post($"/api/admin/app-chats/{c.CustomerId}/finish", owner, new { sendServiceList = withServices })).Status);
        Assert.Equal(("none", "none"), await Talk("talk-end", c.CustomerId, c.Token, owner));
        Assert.Equal(0, (await Get("/api/admin/app-chats/unread-count", owner)).Body.GetProperty("count").GetInt32());
        var last = (await Get("/api/customer/chats/talk-end/messages", c.Token)).Body.GetProperty("messages").EnumerateArray().Last();
        Assert.Equal(withServices, last.GetProperty("text").GetString()!.Contains("תספורת"));
        Assert.Equal("/talk-end/book", last.GetProperty("notice").GetProperty("url").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await Post($"/api/admin/app-chats/{c.CustomerId}/messages", owner, new { text = "one more" })).Status);
        Assert.Equal(HttpStatusCode.Conflict, (await Post($"/api/admin/app-chats/{c.CustomerId}/finish", owner, new { sendServiceList = false })).Status);

        Assert.Equal(HttpStatusCode.OK, (await Post("/api/customer/chats/talk-end/talk", c.Token)).Status);
        Assert.Equal(("asked", "asked"), await Talk("talk-end", c.CustomerId, c.Token, owner));
    }

    [Fact]
    public async Task ARequest_CanBeDeclinedOrTakenBack_ButNotSentAllDay()
    {
        var (_, owner) = await SeedOwner("talk-no");
        var c = await LoginCustomerViaWhatsAppAsync("+972501230022");
        const string mine = "/api/customer/chats/talk-no";
        await Post($"{mine}/talk", c.Token);
        // The owner can only answer a request, not finish it.
        Assert.Equal(HttpStatusCode.Conflict, (await Post($"/api/admin/app-chats/{c.CustomerId}/finish", owner, new { sendServiceList = false })).Status);
        Assert.Equal(HttpStatusCode.OK, (await Post($"/api/admin/app-chats/{c.CustomerId}/talk", owner, new { approve = false })).Status);
        Assert.Equal("talkDeclined", await LastKind($"{mine}/messages", c.Token));

        await Post($"{mine}/talk", c.Token);
        Assert.Equal(HttpStatusCode.OK, (await Post($"{mine}/talk/end", c.Token)).Status);
        Assert.Equal("talkWithdrawn", await LastKind($"{mine}/messages", c.Token));
        Assert.Equal(0, (await Get("/api/admin/app-chats/unread-count", owner)).Body.GetProperty("count").GetInt32());

        for (var i = 0; i < 3; i++)
        {
            Assert.Equal(HttpStatusCode.OK, (await Post($"{mine}/talk", c.Token)).Status);
            await Post($"{mine}/talk/end", c.Token);
        }
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Post($"{mine}/talk", c.Token)).Status);
    }

    [Fact]
    public async Task AnOpenChat_ClosesADayAfterItsLastMessage()
    {
        var (_, owner) = await SeedOwner("talk-day");
        var c = await LoginCustomerViaWhatsAppAsync("+972501230023");
        await OpenTalk("talk-day", c.CustomerId);
        await Post("/api/customer/chats/talk-day/messages", c.Token, new { text = "hi" });
        using (var db = Db())
        {
            var talk = await db.AppChatTalks.SingleAsync();
            Assert.True(talk.OpenUntil > DateTime.UtcNow.AddHours(23));
            talk.OpenUntil = DateTime.UtcNow.AddMinutes(-1);
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.Conflict, (await Post("/api/customer/chats/talk-day/messages", c.Token, new { text = "still there?" })).Status);
        Assert.Equal(HttpStatusCode.OK, (await Post("/api/customer/chats/talk-day/talk", c.Token)).Status);
        Assert.Equal(("asked", "asked"), await Talk("talk-day", c.CustomerId, c.Token, owner));
    }

    [Fact]
    public async Task ARequest_IsEmailedToAnOwnerWhoWantsQuestionsByEmail()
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
        await Post("/api/customer/chats/talk-mail/talk", c.Token);
        Assert.Contains("Dana Levi", Assert.Single(Factory.OwnerEmail.Sent, m => m.Email == "desk@example.com").Body);
    }

    [Fact]
    public async Task SwitchedOff_NobodyCanAsk_AndOpenChatsEnd()
    {
        var (businessId, owner) = await SeedOwner("talk-off");
        var open = await LoginCustomerViaWhatsAppAsync("+972501230025");
        var waiting = await LoginCustomerViaWhatsAppAsync("+972501230026");
        await OpenTalk("talk-off", open.CustomerId);
        await Post("/api/customer/chats/talk-off/talk", waiting.Token);

        Assert.Equal(HttpStatusCode.OK, (await Call(HttpMethod.Patch, "/api/admin/settings", owner, new { chatbotInquiryEnabled = false })).Status);

        Assert.Equal(("none", "none"), await Talk("talk-off", open.CustomerId, open.Token, owner));
        Assert.Equal(("none", "none"), await Talk("talk-off", waiting.CustomerId, waiting.Token, owner));
        Assert.Equal("talkEnded", await LastKind("/api/customer/chats/talk-off/messages", open.Token));
        Assert.Equal("talkDeclined", await LastKind("/api/customer/chats/talk-off/messages", waiting.Token));
        Assert.Equal(HttpStatusCode.Conflict, (await Call(HttpMethod.Post, "/api/customer/chats/talk-off/talk", waiting.Token)).Status);
        Assert.False((await Call(HttpMethod.Get, "/api/customer/chats/talk-off/messages", waiting.Token)).Body.GetProperty("mayAsk").GetBoolean());
        Assert.False((await Client.GetFromJsonAsync<JsonElement>("/api/talk-off/info")).GetProperty("takesMessages").GetBoolean());

        await Call(HttpMethod.Patch, "/api/admin/settings", owner, new { chatbotInquiryEnabled = true });
        Assert.Equal(HttpStatusCode.OK, (await Call(HttpMethod.Post, "/api/customer/chats/talk-off/talk", waiting.Token)).Status);
    }

    // An owner in the app who asked for WhatsApp gets it too, on the number they chose.
    [Theory]
    [InlineData(null, "platform")]
    [InlineData("+972501239999", "own")]
    public async Task ARequest_ReachesTheOwnersPrivateWhatsApp(string? linked, string from)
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
        await Post($"/api/customer/chats/{slug}/talk", c.Token);
        var text = linked is null
            ? Assert.Single(Factory.WhatsAppBridge.Sent, m => m.ToPhone == "+972501238888" && m.BusinessId == PlatformWhatsApp.SessionId).Message
            : Assert.Single(Factory.WhatsAppSender.Sent, m => m.Phone == "+972501238888").Message;
        Assert.Contains("Dana Levi", text);
    }
}
