using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using BarberSaas.Api.Tests.Fakes;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// The mobile app's phone notifications (PushDevicesController, PushService). No WhatsApp number
// is linked in any of these, as for a business that only uses the app.
public class PushNotificationTests : IntegrationTestBase
{
    private const string Phone = "+972501240001";
    private record RegisterResponse(string? DevCode);
    private record Shop(string Id, string Slug, string Token, string ItemId, string Date);

    public PushNotificationTests() => Factory.Push.Enabled = true;

    private async Task<Shop> SeedShop(string slug)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Push Shop", email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var token = (await (await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code))).Content.ReadFromJsonAsync<LoginResponse>())!.Token;
        var item = await (await Send(HttpMethod.Post, "/api/admin/items", token, new CreateItemRequest("Cut", "قص", "תספורת", 30, 20m))).Content.ReadFromJsonAsync<ItemDto>();
        var date = AppClock.Now.Date.AddDays(1);
        await Send(HttpMethod.Post, "/api/admin/schedule", token, new List<WorkingHoursDto> { new(null, (int)date.DayOfWeek, "09:00", "18:00", true) });
        using var db = Db();
        await db.Businesses.Where(b => b.Slug == slug).ExecuteUpdateAsync(u => u.SetProperty(b => b.ChatbotInquiryEnabled, true));
        return new(await db.Businesses.Where(b => b.Slug == slug).Select(b => b.Id).FirstAsync(), slug, token, item!.Id, date.ToString("yyyy-MM-dd"));
    }

    private Task<HttpResponseMessage> Send(HttpMethod method, string url, string token, object? body = null)
    {
        var req = new HttpRequestMessage(method, url) { Content = body is null ? null : JsonContent.Create(body, body.GetType()) };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return Client.SendAsync(req);
    }

    private async Task AddPhone(string side, string token, string device, string language = "EN") =>
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Post, $"/api/{side}/push-devices", token, new { token = device, language })).StatusCode);

    private async Task<string> Book(Shop shop, string customerToken, string time = "09:00")
    {
        var resp = await Send(HttpMethod.Post, $"/api/{shop.Slug}/appointments", customerToken,
            new BookAppointmentRequest(shop.ItemId, shop.Date, time, "Dana", Phone, null, CustomerFamilyName: "Levi"));
        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        return (await resp.Content.ReadFromJsonAsync<BookAppointmentResponse>())!.AppointmentId;
    }

    // What was sent since the last call.
    private List<FakePushSender.SentPush> Sent()
    {
        var sent = Factory.Push.Sent.ToList();
        Factory.Push.Sent.Clear();
        return sent;
    }

    [Fact]
    public async Task OwnerHearsAboutBookingMoveAndCancel_InTheirPhonesLanguage()
    {
        var shop = await SeedShop("push-owner");
        var customer = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        await AddPhone("admin", shop.Token, "owner-he", "HE");
        await AddPhone("admin", shop.Token, "owner-en");
        Assert.Empty(Sent());

        var id = await Book(shop, customer.Token);
        var booked = Sent();
        Assert.Equal(["owner-en", "owner-he"], booked.Select(p => p.Token).Order());
        Assert.Contains("Dana Levi booked Cut", booked.Single(p => p.Token == "owner-en").Text);
        Assert.Contains("תספורת", booked.Single(p => p.Token == "owner-he").Text);
        Assert.All(booked, p => Assert.Equal($"/admin/appointments/{id}", p.Url));

        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Patch, $"/api/customer/appointments/{id}/reschedule", customer.Token, new { date = shop.Date, startTime = "11:00" })).StatusCode);
        Assert.Contains(Sent(), p => p.Text.Contains("at 09:00 to") && p.Text.Contains("at 11:00"));

        await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", customer.Token);
        Assert.Contains(Sent(), p => p.Title == "Booking cancelled");
    }

    [Fact]
    public async Task ACancellationRequest_WaitsForAnOwnerWhoHasTheApp()
    {
        var shop = await SeedShop("push-ask");
        var customer = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        using (var db = Db())
        {
            db.Businesses.First(b => b.Id == shop.Id).RequireApprovalOnCustomerCancel = true;
            db.SaveChanges();
        }
        await AddPhone("admin", shop.Token, "owner");
        await AddPhone("customer", customer.Token, "customer");
        var id = await Book(shop, customer.Token);
        Sent();

        await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", customer.Token);
        Assert.Equal("Asks to cancel", Assert.Single(Sent()).Title);
        using (var db = Db()) Assert.True(db.Appointments.First(a => a.Id == id).PendingCancellationApproval);

        await Send(HttpMethod.Patch, $"/api/admin/appointments/{id}", shop.Token, new { status = "CANCELLED" });
        var approved = Assert.Single(Sent());
        Assert.Equal(("customer", "Cancellation approved", $"/account/bookings/{id}"), (approved.Token, approved.Title, approved.Url));
    }

    [Fact]
    public async Task CustomerHearsWhatTheOwnerDid_BookMoveKeepCancelAndSeries()
    {
        var shop = await SeedShop("push-by-owner");
        var customer = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        // A first booking of their own makes them this business's customer.
        await Book(shop, customer.Token, "15:00");
        await AddPhone("customer", customer.Token, "customer");
        // The owner is only told of what the customer does.
        await AddPhone("admin", shop.Token, "owner");
        string customerId;
        using (var db = Db())
        {
            db.Businesses.First(b => b.Id == shop.Id).RequireApprovalOnCustomerCancel = true;
            db.SaveChanges();
            customerId = db.Customers.First(c => c.BusinessId == shop.Id).Id;
        }
        Sent();

        var made = await Send(HttpMethod.Post, "/api/admin/appointments", shop.Token,
            new CreateAdminAppointmentRequest(customerId, null, null, shop.ItemId, shop.Date, "10:00", null));
        Assert.True(made.IsSuccessStatusCode, await made.Content.ReadAsStringAsync());
        var booked = Assert.Single(Sent());
        Assert.StartsWith("/account/bookings/", booked.Url);
        var id = booked.Url.Split('/')[^1];

        await Send(HttpMethod.Patch, $"/api/admin/appointments/{id}/reschedule", shop.Token, new { date = shop.Date, startTime = "12:00" });
        Assert.Contains("12:00", Assert.Single(Sent()).Text);

        await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", customer.Token);
        Assert.Equal("owner", Assert.Single(Sent()).Token);
        await Send(HttpMethod.Post, $"/api/admin/appointments/{id}/keep", shop.Token);
        var kept = Assert.Single(Sent());
        Assert.Equal(("customer", booked.Url), (kept.Token, kept.Url));

        await Send(HttpMethod.Patch, $"/api/admin/appointments/{id}", shop.Token, new { status = "CANCELLED" });
        Assert.Equal("customer", Assert.Single(Sent()).Token);

        var series = await Send(HttpMethod.Post, "/api/admin/recurring", shop.Token,
            new CreateRecurringSeriesRequest(customerId, null, null, shop.ItemId, (int)DateTime.Parse(shop.Date).DayOfWeek, "16:00", null));
        Assert.True(series.IsSuccessStatusCode, await series.Content.ReadAsStringAsync());
        // One for the whole series, not one a week.
        Assert.Equal("customer", Assert.Single(Sent()).Token);
    }

    [Fact]
    public async Task ChatMessages_ReachTheOtherSideOnly()
    {
        var shop = await SeedShop("push-chat");
        var customer = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        await AddPhone("admin", shop.Token, "owner");
        await AddPhone("customer", customer.Token, "customer");

        await Send(HttpMethod.Post, $"/api/customer/chats/{shop.Slug}/talk", customer.Token);
        Assert.Equal(new("owner", "Wants to talk to you", "Dana Levi asked to talk to you.", $"/admin/app-chats/{customer.CustomerId}"), Assert.Single(Sent()));
        await Send(HttpMethod.Post, $"/api/admin/app-chats/{customer.CustomerId}/talk", shop.Token, new { approve = true });
        Assert.Equal(new("customer", "The chat is open", "Push Shop approved. You can write now.", $"/account/chats/{shop.Slug}"), Assert.Single(Sent()));

        await Send(HttpMethod.Post, $"/api/customer/chats/{shop.Slug}/messages", customer.Token, new { text = "Running late" });
        Assert.Equal(new("owner", "Dana Levi", "Running late", $"/admin/app-chats/{customer.CustomerId}"), Assert.Single(Sent()));

        await Send(HttpMethod.Post, $"/api/admin/app-chats/{customer.CustomerId}/messages", shop.Token, new { text = "No problem" });
        Assert.Equal(new("customer", "Push Shop", "No problem", $"/account/chats/{shop.Slug}"), Assert.Single(Sent()));
    }

    [Fact]
    public async Task Reminders_ReachCustomersWithTheApp_Once()
    {
        var shop = await SeedShop("push-remind");
        var customer = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        await AddPhone("customer", customer.Token, "customer");
        await Book(shop, customer.Token, "17:00");
        Sent();

        for (var run = 0; run < 2; run++) await Send(HttpMethod.Get, "/api/cron/reminders", TestWebApplicationFactory.CronSecret);
        Assert.Contains("Cut with Push Shop", Assert.Single(Sent()).Text);
    }

    [Fact]
    public async Task AFreedTime_IsOfferedToAWaitingCustomerWithTheApp()
    {
        var shop = await SeedShop("push-wait");
        var holder = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        var noApp = await LoginCustomerViaWhatsAppAsync("+972501240002");
        var waiting = await LoginCustomerViaWhatsAppAsync("+972501240003");
        await AddPhone("customer", waiting.Token, "waiting");
        var id = await Book(shop, holder.Token);
        using (var db = Db())
        {
            db.Businesses.First(b => b.Id == shop.Id).WaitlistEnabled = true;
            db.WaitlistEntries.Add(new WaitlistEntry { AppointmentId = id, BusinessId = shop.Id, CustomerAccountId = noApp.CustomerId, CreatedAt = DateTime.UtcNow.AddMinutes(-5) });
            db.WaitlistEntries.Add(new WaitlistEntry { AppointmentId = id, BusinessId = shop.Id, CustomerAccountId = waiting.CustomerId });
            db.SaveChanges();
        }

        await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", holder.Token);
        var offer = Assert.Single(Sent());
        Assert.Equal(("waiting", "A time opened up"), (offer.Token, offer.Title));
        Assert.Equal($"/{shop.Slug}/book?itemId={shop.ItemId}&date={shop.Date}&time=09:00", offer.Url);
    }

    [Fact]
    public async Task APhone_BelongsToWhoeverSignedInLast_AndIsForgottenWhenAskedOrGone()
    {
        var shop = await SeedShop("push-phone");
        var first = await LoginCustomerViaWhatsAppAsync(Phone);
        var second = await LoginCustomerViaWhatsAppAsync("+972501240002");
        await AddPhone("admin", shop.Token, "phone");
        await AddPhone("customer", first.Token, "phone");
        await AddPhone("customer", second.Token, "phone");
        using (var db = Db())
        {
            Assert.Equal(second.CustomerId, Assert.Single(db.PushDevices.Where(d => d.CustomerAccountId != null)).CustomerAccountId);
            Assert.Equal(1, db.PushDevices.Count(d => d.BusinessId == shop.Id));
        }

        // Someone else can't remove it; its owner can.
        await Send(HttpMethod.Post, "/api/customer/push-devices/remove", first.Token, new { token = "phone" });
        using (var db = Db()) Assert.Equal(2, db.PushDevices.Count());
        await Send(HttpMethod.Post, "/api/customer/push-devices/remove", second.Token, new { token = "phone" });
        using (var db = Db()) Assert.Equal(1, db.PushDevices.Count());

        Factory.Push.GoneTokens.Add("phone");
        await Send(HttpMethod.Post, $"/api/customer/chats/{shop.Slug}/talk", first.Token);
        using (var db = Db()) Assert.Empty(db.PushDevices);
    }

    [Theory]
    [InlineData("", "EN")]
    [InlineData("phone", "FR")]
    public async Task BadRegistrations_AreRefused(string token, string language)
    {
        var customer = await LoginCustomerViaWhatsAppAsync(Phone);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, "/api/customer/push-devices", customer.Token, new { token, language })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Post, "/api/admin/push-devices", customer.Token, new { token = "phone", language = "EN" })).StatusCode);
    }
}
