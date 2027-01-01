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

// The latest time to cancel, "did not come", private notes, comment alerts and the month's summary.
public class OwnerToolsTests : IntegrationTestBase
{
    private const string Phone = "+972501260001";
    private record RegisterResponse(string? DevCode);
    private record Shop(string Id, string Slug, string Token, string ItemId);

    public OwnerToolsTests() => Factory.Push.Enabled = true;

    private async Task<Shop> SeedShop(string slug)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Tool Shop", email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var token = (await (await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code))).Content.ReadFromJsonAsync<LoginResponse>())!.Token;
        var item = await (await Send(HttpMethod.Post, "/api/admin/items", token, new CreateItemRequest("Cut", "قص", "תספורת", 30, 20m))).Content.ReadFromJsonAsync<ItemDto>();
        await Send(HttpMethod.Post, "/api/admin/schedule", token, Enumerable.Range(0, 7).Select(d => new WorkingHoursDto(null, d, "09:00", "18:00", true)).ToList());
        using var db = Db();
        return new(await db.Businesses.Where(b => b.Slug == slug).Select(b => b.Id).FirstAsync(), slug, token, item!.Id);
    }

    private Task<HttpResponseMessage> Send(HttpMethod method, string url, string token, object? body = null, string lang = "EN")
    {
        var req = new HttpRequestMessage(method, url) { Content = body is null ? null : JsonContent.Create(body, body.GetType()) };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        req.Headers.Add("X-Lang", lang);
        return Client.SendAsync(req);
    }
    private async Task<JsonElement> Read(string url, string token, string lang = "EN") =>
        JsonDocument.Parse(await (await Send(HttpMethod.Get, url, token, lang: lang)).Content.ReadAsStringAsync()).RootElement;
    private async Task<string> Error(HttpResponseMessage resp) => JsonDocument.Parse(await resp.Content.ReadAsStringAsync()).RootElement.GetProperty("error").GetString()!;

    private async Task<(string Id, string Token)> Book(Shop shop, string customer, DateTime day, string time = "09:00")
    {
        var resp = await Send(HttpMethod.Post, $"/api/{shop.Slug}/appointments", customer,
            new BookAppointmentRequest(shop.ItemId, day.ToString("yyyy-MM-dd"), time, "Dana", Phone, null, CustomerFamilyName: "Levi"));
        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        var made = (await resp.Content.ReadFromJsonAsync<BookAppointmentResponse>())!;
        return (made.AppointmentId, made.CancelToken);
    }

    private async Task<string> AddPast(Shop shop, string customerId, DateTime day, AppointmentStatus status = AppointmentStatus.CONFIRMED, bool noShow = false, string start = "09:00")
    {
        using var db = Db();
        var a = new Appointment { BusinessId = shop.Id, CustomerId = customerId, ItemId = shop.ItemId, Date = DateTime.SpecifyKind(day.Date, DateTimeKind.Utc), StartTime = start, EndTime = start[..3] + "30", Status = status, NoShow = noShow };
        db.Appointments.Add(a);
        await db.SaveChangesAsync();
        return a.Id;
    }

    private async Task<string> AddCustomer(Shop shop, string phone = Phone)
    {
        using var db = Db();
        var c = new Customer { BusinessId = shop.Id, Name = "Dana", FamilyName = "Levi", Phone = phone };
        db.Customers.Add(c);
        await db.SaveChangesAsync();
        return c.Id;
    }

    [Fact]
    public async Task CancelHoursBefore_StopsTheCustomerEverywhere_NotTheOwner()
    {
        var shop = await SeedShop("tool-late");
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Patch, "/api/admin/settings", shop.Token, new { cancelHoursBefore = 0 })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Patch, "/api/admin/settings", shop.Token, new { cancelHoursBefore = 72 })).StatusCode);
        // A save without the field leaves it, and customers are told before they book.
        await Send(HttpMethod.Patch, "/api/admin/settings", shop.Token, new { description = "Hi" });
        Assert.Equal(72, (await Read($"/api/{shop.Slug}/info", shop.Token)).GetProperty("cancelHoursBefore").GetInt32());

        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        var (soon, soonToken) = await Book(shop, dana.Token, AppClock.Now.Date.AddDays(1));
        var (far, _) = await Book(shop, dana.Token, AppClock.Now.Date.AddDays(6));
        var mine = (await Read("/api/customer/appointments", dana.Token)).EnumerateArray().ToDictionary(a => a.GetProperty("id").GetString()!);
        Assert.False(mine[soon].GetProperty("canChange").GetBoolean());
        Assert.True(mine[far].GetProperty("canChange").GetBoolean());

        var move = new { date = AppClock.Now.Date.AddDays(8).ToString("yyyy-MM-dd"), startTime = "10:00" };
        HttpResponseMessage[] refused = [
            await Send(HttpMethod.Post, $"/api/customer/appointments/{soon}/cancel", dana.Token),
            await Send(HttpMethod.Patch, $"/api/customer/appointments/{soon}/reschedule", dana.Token, move),
            await Client.DeleteAsync($"/api/{shop.Slug}/appointments/{soon}?token={soonToken}"),
            await Client.PatchAsJsonAsync($"/api/{shop.Slug}/appointments/{soon}?token={soonToken}", move)];
        foreach (var r in refused)
        {
            Assert.Equal(HttpStatusCode.Conflict, r.StatusCode);
            Assert.Equal(AppointmentStatusHelper.TooLate, await Error(r));
        }
        Assert.Contains("מאוחר", await Error(await Send(HttpMethod.Post, $"/api/customer/appointments/{soon}/cancel", dana.Token, lang: "HE")));
        // No buttons for it on Notifications either.
        var notices = (await Read("/api/customer/notifications", dana.Token)).EnumerateArray().ToDictionary(n => n.GetProperty("appointmentId").GetString()!, n => n.GetProperty("actions").GetArrayLength());
        Assert.Equal((0, 2), (notices[soon], notices[far]));

        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Post, $"/api/customer/appointments/{far}/cancel", dana.Token)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Patch, $"/api/admin/appointments/{soon}", shop.Token, new { status = "CANCELLED" })).StatusCode);
    }

    [Fact]
    public async Task NoShow_OnlyOnAVisitThatIsOver_AndIsNotCountedAsAVisit()
    {
        var shop = await SeedShop("tool-noshow");
        var customer = await AddCustomer(shop);
        var over = await AddPast(shop, customer, AppClock.Now.AddDays(-3));
        await AddPast(shop, customer, AppClock.Now.AddDays(-10));
        var coming = await AddPast(shop, customer, AppClock.Now.AddDays(3));

        Assert.Equal(HttpStatusCode.Conflict, (await Send(HttpMethod.Put, $"/api/admin/appointments/{coming}/no-show", shop.Token, new { noShow = true })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Put, $"/api/admin/appointments/{over}/no-show", (await SeedShop("tool-other")).Token, new { noShow = true })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Put, $"/api/admin/appointments/{over}/no-show", shop.Token, new { noShow = true })).StatusCode);
        Assert.True((await Read($"/api/admin/appointments/{over}", shop.Token)).GetProperty("noShow").GetBoolean());
        var row = (await Read("/api/admin/customers", shop.Token)).EnumerateArray().Single();
        Assert.Equal((1, 1), (row.GetProperty("visits").GetInt32(), row.GetProperty("noShows").GetInt32()));
        Assert.Equal(AppClock.Now.AddDays(-10).ToString("yyyy-MM-dd"), row.GetProperty("lastVisit").GetString());
        await Send(HttpMethod.Put, $"/api/admin/appointments/{over}/no-show", shop.Token, new { noShow = false });
        Assert.Equal(2, (await Read("/api/admin/customers", shop.Token)).EnumerateArray().Single().GetProperty("visits").GetInt32());
    }

    [Fact]
    public async Task OwnerNotes_AreForThisOwnerOnly()
    {
        var shop = await SeedShop("tool-notes");
        var other = await SeedShop("tool-notes-b");
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        var (id, cancel) = await Book(shop, dana.Token, AppClock.Now.Date.AddDays(1));
        var customer = (await Read("/api/admin/customers", shop.Token)).EnumerateArray().Single().GetProperty("id").GetString();

        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Put, $"/api/admin/customers/{customer}/notes", other.Token, new { notes = "x" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Put, $"/api/admin/customers/{customer}/notes", shop.Token, new { notes = new string('a', 1001) })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Put, $"/api/admin/customers/{customer}/notes", shop.Token, new { notes = " Color 6.1 secretword " })).StatusCode);
        Assert.Equal("Color 6.1 secretword", (await Read("/api/admin/customers", shop.Token)).EnumerateArray().Single().GetProperty("ownerNotes").GetString());
        Assert.Equal("Color 6.1 secretword", (await Read($"/api/admin/appointments/{id}", shop.Token)).GetProperty("ownerNotes").GetString());

        foreach (var url in new[] { "/api/customer/appointments", "/api/customer/notifications", $"/api/{shop.Slug}/appointments/{id}?token={cancel}", $"/api/{shop.Slug}/info" })
            Assert.DoesNotContain("secretword", await (await Send(HttpMethod.Get, url, dana.Token)).Content.ReadAsStringAsync());
        using (var db = Db()) Assert.DoesNotContain(await db.ActivityLogs.Select(l => l.Description ?? "").ToListAsync(), d => d.Contains("secretword"));

        // The account goes, and what was written about the person with it.
        await Send(HttpMethod.Delete, "/api/customer/account", dana.Token);
        using (var db = Db()) Assert.Null((await db.Customers.SingleAsync(c => c.Id == customer)).OwnerNotes);
    }

    [Fact]
    public async Task Comment_TellsTheOwner_UntilSeenOrDeleted()
    {
        var shop = await SeedShop("tool-comment");
        using (var db = Db()) { db.BusinessPosts.Add(new() { Id = "tool-post", BusinessId = shop.Id, Url = "/x.jpg" }); await db.SaveChangesAsync(); }
        await Send(HttpMethod.Post, "/api/admin/push-devices", shop.Token, new { token = "owner-phone", language = "EN" });
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        Task<int> Unread() => Read("/api/admin/app-chats/unread-count", shop.Token).ContinueWith(t => t.Result.GetProperty("notices").GetInt32());
        Assert.Equal(0, await Unread());

        Assert.Equal(HttpStatusCode.Created, (await Send(HttpMethod.Post, "/api/customer/posts/tool-post/comments", dana.Token, new { text = "Lovely" })).StatusCode);
        Assert.Equal(1, await Unread());
        var notice = (await Read("/api/admin/app-notifications", shop.Token)).EnumerateArray().Single();
        Assert.Equal(("comment", "Lovely", "/admin/posts?comments=tool-post", true),
            (notice.GetProperty("kind").GetString(), notice.GetProperty("text").GetString(), notice.GetProperty("url").GetString(), notice.GetProperty("isNew").GetBoolean()));
        var sent = Assert.Single(Factory.Push.Sent);
        Assert.Contains("Lovely", sent.ToString());
        // The customer isn't told about their own words, nor the owner about an answer of their own.
        Assert.Empty((await Read("/api/customer/notifications", dana.Token)).EnumerateArray());
        await Send(HttpMethod.Post, "/api/admin/posts/tool-post/comments", shop.Token, new { text = "Thanks" });
        Assert.Equal(1, await Unread());

        await Send(HttpMethod.Post, "/api/admin/app-notifications/read", shop.Token);
        Assert.Equal(0, await Unread());
        Assert.Single((await Read("/api/admin/app-notifications", shop.Token)).EnumerateArray());
        using (var db = Db()) await db.PostComments.Where(c => c.CustomerAccountId != null).ExecuteDeleteAsync();
        Assert.Empty((await Read("/api/admin/app-notifications", shop.Token)).EnumerateArray());
    }

    [Fact]
    public async Task Summary_CountsOneMonth()
    {
        var shop = await SeedShop("tool-summary");
        var (dana, noa) = (await AddCustomer(shop), await AddCustomer(shop, "+972501260002"));
        // March 2026 starts on a Sunday.
        await AddPast(shop, dana, new(2026, 2, 10));
        await AddPast(shop, dana, new(2026, 3, 3));
        await AddPast(shop, noa, new(2026, 3, 10));
        await AddPast(shop, noa, new(2026, 3, 11));
        await AddPast(shop, noa, new(2026, 3, 12), noShow: true);
        await AddPast(shop, dana, new(2026, 3, 13), AppointmentStatus.CANCELLED);
        await AddPast(shop, dana, new(2026, 4, 1));

        var m = (await (await Send(HttpMethod.Get, "/api/admin/summary?month=2026-03", shop.Token)).Content.ReadFromJsonAsync<MonthSummaryDto>())!;
        Assert.Equal(new MonthSummaryDto("2026-03", Visits: 3, Cancelled: 1, NoShows: 1, NewCustomers: 1, BusiestDay: 2, PreviousVisits: 1), m);
        var empty = (await (await Send(HttpMethod.Get, "/api/admin/summary?month=2025-01", shop.Token)).Content.ReadFromJsonAsync<MonthSummaryDto>())!;
        Assert.Equal((0, null), (empty.Visits, empty.BusiestDay));
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Get, "/api/admin/summary", shop.Token)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Get, "/api/admin/summary?month=2026-13", shop.Token)).StatusCode);
    }
}
