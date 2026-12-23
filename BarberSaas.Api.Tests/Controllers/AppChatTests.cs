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
// OwnerAppChatController). No WhatsApp number is linked in any of these.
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
    public async Task OwnerCanStartAChat_WithACustomerWhoBooked()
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

        // Ready messages work before anyone has written; not for a phone this business doesn't know.
        var ready = "/api/admin/chats/system-message?kind=page&phone=";
        Assert.Equal(HttpStatusCode.OK, (await Get(ready + Uri.EscapeDataString(customer.Phone), owner)).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await Get(ready + Uri.EscapeDataString("+972501239999"), owner)).Status);

        Assert.Equal(customer.CustomerId, (await Get($"/api/admin/app-chats/for-customer/{rowId}", owner)).Body.GetProperty("accountId").GetString());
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
}
