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

// What an owner's block stops (Services/Blocks), and what stays. Messages: AppChatTests.
public class BlockedCustomerTests : IntegrationTestBase
{
    private record RegisterResponse(string? DevCode);

    private async Task<(HttpStatusCode Status, JsonElement Body)> Call(HttpMethod method, string url, string? token, object? body = null)
    {
        var req = new HttpRequestMessage(method, url) { Content = body is null ? null : JsonContent.Create(body) };
        if (token is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var resp = await Client.SendAsync(req);
        var text = await resp.Content.ReadAsStringAsync();
        return (resp.StatusCode, text.StartsWith('{') || text.StartsWith('[') ? JsonDocument.Parse(text).RootElement : default);
    }

    private async Task<(string Id, string Token, string ItemId)> Seed(string slug)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Shop", email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var token = (await (await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code))).Content.ReadFromJsonAsync<LoginResponse>())!.Token;
        var item = (await Call(HttpMethod.Post, "/api/admin/items", token, new CreateItemRequest("Cut", "Cut", "Cut", 30, 20m))).Body.GetProperty("id").GetString()!;
        await Call(HttpMethod.Post, "/api/admin/schedule", token, Enumerable.Range(0, 7).Select(d => new WorkingHoursDto(null, d, "09:00", "18:00", true)));
        using var db = Db();
        await db.Businesses.Where(b => b.Slug == slug).ExecuteUpdateAsync(u => u.SetProperty(b => b.ChatbotInquiryEnabled, true)
            .SetProperty(b => b.WaitlistEnabled, true).SetProperty(b => b.PublicWhatsApp, "+972500000001").SetProperty(b => b.City, "Haifa").SetProperty(b => b.IsListed, true));
        var id = await db.Businesses.Where(b => b.Slug == slug).Select(b => b.Id).FirstAsync();
        db.BusinessPosts.Add(new BusinessPost { Id = $"{slug}-post", BusinessId = id, Url = "/x.jpg" });
        await db.SaveChangesAsync();
        return (id, token, item);
    }

    [Fact]
    public async Task TheBusinessIsClosedToThem_UntilUnblocked()
    {
        var (_, owner, item) = await Seed("shut-one");
        var (_, _, otherItem) = await Seed("shut-two");
        var c = await LoginCustomerViaWhatsAppAsync("+972501240001", "Dana", "Levi");
        var someone = await LoginCustomerViaWhatsAppAsync("+972501240002", "Noa", "Cohen");
        var day = AppClock.Now.Date.AddDays(1).ToString("yyyy-MM-dd");
        Task<(HttpStatusCode Status, JsonElement Body)> Book(string token, string slug, string itemId, string time) =>
            Call(HttpMethod.Post, $"/api/{slug}/appointments", token, new BookAppointmentRequest(itemId, day, time, "Name", "", null));

        var kept = (await Book(c.Token, "shut-one", item, "09:00")).Body.GetProperty("appointmentId").GetString()!;
        var taken = (await Book(someone.Token, "shut-one", item, "10:00")).Body.GetProperty("appointmentId").GetString()!;
        string cancelToken;
        using (var db = Db()) cancelToken = (await db.Appointments.FirstAsync(a => a.Id == kept)).CancelToken;

        // Every way in, each with the answer it gives while open and while blocked.
        var post = "/api/customer/posts/shut-one-post";
        async Task<List<HttpStatusCode>> Tries(string time, string moveTo, string moveTo2) =>
        [
            (await Book(c.Token, "shut-one", item, time)).Status,
            (await Call(HttpMethod.Patch, $"/api/customer/appointments/{kept}/reschedule", c.Token, new { date = day, startTime = moveTo })).Status,
            (await Call(HttpMethod.Patch, $"/api/shut-one/appointments/{kept}?token={cancelToken}", null, new { date = day, startTime = moveTo2 })).Status,
            (await Call(HttpMethod.Post, $"/api/shut-one/waitlist/{taken}", c.Token)).Status,
            (await Call(HttpMethod.Post, "/api/businesses/shut-one/follow", c.Token)).Status,
            (await Call(HttpMethod.Post, $"{post}/like", c.Token, new { liked = true })).Status,
            (await Call(HttpMethod.Post, $"{post}/comments", c.Token, new { text = "hi" })).Status,
            (await Call(HttpMethod.Post, "/api/customer/chats/shut-one/messages", c.Token, new { text = "hi" })).Status,
            (await Call(HttpMethod.Patch, $"/api/customer/appointments/{kept}/notes", c.Token, new { notes = "hi" })).Status,
        ];
        async Task<List<int>> Lists(string token) =>
        [
            (await Call(HttpMethod.Get, "/api/businesses/search?query=shut-one", token)).Body.GetProperty("items").GetArrayLength(),
            (await Call(HttpMethod.Post, "/api/businesses/near", token, new { lat = 32.8, lng = 35.0 })).Body.EnumerateArray().Count(b => b.GetRawText().Contains("shut-one")),
            (await Call(HttpMethod.Post, "/api/businesses/map", token, new { lat = 32.8, lng = 35.0, km = 20000, query = "shut-one" })).Body.GetProperty("items").GetArrayLength(),
            (await Call(HttpMethod.Get, "/api/businesses/followed", token)).Body.EnumerateArray().Count(b => b.GetProperty("slug").GetString() == "shut-one"),
            (await Call(HttpMethod.Get, "/api/customer/feed?take=10", token)).Body.EnumerateArray().Count(p => p.GetProperty("businessSlug").GetString() == "shut-one"),
            (await Call(HttpMethod.Get, "/api/businesses/shut-one/posts", token)).Body.GetArrayLength(),
        ];
        async Task<(bool Books, bool Talks, string? WhatsApp)> Page(string token)
        {
            var b = (await Call(HttpMethod.Get, "/api/shut-one/info", token)).Body;
            return (b.GetProperty("acceptsBookings").GetBoolean(), b.GetProperty("takesMessages").GetBoolean(), b.GetProperty("publicWhatsApp").GetString());
        }

        Assert.Equal([1, 1, 1, 1, 1, 1], await Lists(c.Token));
        Assert.Equal((true, true, "+972500000001"), await Page(c.Token));

        var block = $"/api/admin/app-chats/{c.CustomerId}/block";
        Assert.Equal(HttpStatusCode.OK, (await Call(HttpMethod.Post, block, owner, new { blocked = true })).Status);

        Assert.Equal([HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden,
            HttpStatusCode.Conflict, HttpStatusCode.Conflict, HttpStatusCode.Conflict, HttpStatusCode.Conflict], await Tries("11:00", "12:00", "12:30"));
        Assert.Equal([0, 0, 0, 0, 0, 0], await Lists(c.Token));
        Assert.Equal((false, false, null), await Page(c.Token));
        Assert.False((await Call(HttpMethod.Get, "/api/posts/shut-one-post/comments", c.Token)).Body.GetProperty("open").GetBoolean());
        // Nobody else is affected, and neither is this customer anywhere else.
        Assert.Equal((true, true, "+972500000001"), await Page(someone.Token));
        Assert.Equal(1, (await Lists(someone.Token))[0]);
        Assert.Equal(HttpStatusCode.Created, (await Book(c.Token, "shut-two", otherItem, "15:00")).Status);

        // What was booked before stays, without the buttons that no longer work.
        var mine = (await Call(HttpMethod.Get, "/api/customer/appointments", c.Token)).Body.EnumerateArray().First(a => a.GetProperty("id").GetString() == kept);
        Assert.Equal(("09:00", "CONFIRMED", false, false), (mine.GetProperty("startTime").GetString(), mine.GetProperty("status").GetString(),
            mine.GetProperty("takesMessages").GetBoolean(), mine.GetProperty("canBook").GetBoolean()));
        List<string?> Actions(JsonElement notices) => notices.EnumerateArray().First(n => n.GetProperty("appointmentId").GetString() == kept)
            .GetProperty("actions").EnumerateArray().Select(a => a.GetString()).ToList();
        Assert.DoesNotContain("move", Actions((await Call(HttpMethod.Get, "/api/customer/notifications", c.Token)).Body));

        Assert.Equal(HttpStatusCode.OK, (await Call(HttpMethod.Post, block, owner, new { blocked = false })).Status);
        Assert.Equal([1, 1, 1, 1, 1, 1], await Lists(c.Token));
        Assert.DoesNotContain(await Tries("11:00", "12:00", "12:30"), s => (int)s >= 400);

        // Cancelling works also while blocked.
        await Call(HttpMethod.Post, block, owner, new { blocked = true });
        Assert.Equal(HttpStatusCode.OK, (await Call(HttpMethod.Post, $"/api/customer/appointments/{kept}/cancel", c.Token)).Status);
    }

    [Fact]
    public async Task AFreedTime_IsNotOfferedToThem_AndTheirPlaceInLineIsKept()
    {
        var (_, owner, item) = await Seed("shut-line");
        var booker = await LoginCustomerViaWhatsAppAsync("+972501240010");
        var c = await LoginCustomerViaWhatsAppAsync("+972501240011");
        var next = await LoginCustomerViaWhatsAppAsync("+972501240012");
        var day = AppClock.Now.Date.AddDays(1).ToString("yyyy-MM-dd");
        var id = (await Call(HttpMethod.Post, "/api/shut-line/appointments", booker.Token, new BookAppointmentRequest(item, day, "09:00", "Name", "", null))).Body.GetProperty("appointmentId").GetString()!;
        foreach (var who in new[] { c, next }) Assert.Equal(HttpStatusCode.OK, (await Call(HttpMethod.Post, $"/api/shut-line/waitlist/{id}", who.Token)).Status);
        using (var db = Db())
        {
            await db.CustomerAccounts.ExecuteUpdateAsync(u => u.SetProperty(a => a.AppSeenAt, DateTime.UtcNow));
            db.AppChatBlocks.Add(new AppChatBlock { BusinessId = (await db.Businesses.FirstAsync(b => b.Slug == "shut-line")).Id, CustomerAccountId = c.CustomerId });
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.OK, (await Call(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", booker.Token)).Status);
        using var after = Db();
        var line = await after.WaitlistEntries.ToDictionaryAsync(w => w.CustomerAccountId, w => w.Status);
        Assert.Equal((WaitlistEntryStatus.WAITING, WaitlistEntryStatus.NOTIFIED), (line[c.CustomerId], line[next.CustomerId]));
    }
}
