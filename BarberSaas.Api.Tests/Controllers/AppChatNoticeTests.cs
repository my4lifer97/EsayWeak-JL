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

// The app's notifications (AppChatNotices): what WhatsApp told customers and owners about a
// booking, with buttons instead of replies. The chat itself doesn't repeat them.
public class AppChatNoticeTests : IntegrationTestBase
{
    private const string Phone = "+972501250001";
    private record RegisterResponse(string? DevCode);
    private record Shop(string Id, string Slug, string Token, string ItemId, string Date);

    private async Task<Shop> SeedShop(string slug, bool whatsApp = false)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Notice Shop", email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var token = (await (await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code))).Content.ReadFromJsonAsync<LoginResponse>())!.Token;
        var item = JsonDocument.Parse(await (await Send(HttpMethod.Post, "/api/admin/items", token, new CreateItemRequest("Cut", "قص", "תספורת", 30, 20m))).Content.ReadAsStringAsync()).RootElement;
        var date = AppClock.Now.Date.AddDays(1);
        await Send(HttpMethod.Post, "/api/admin/schedule", token, new List<WorkingHoursDto> { new(null, (int)date.DayOfWeek, "09:00", "18:00", true) });
        using var db = Db();
        var business = await db.Businesses.FirstAsync(b => b.Slug == slug);
        business.ChatbotInquiryEnabled = true;
        if (whatsApp) business.WhatsAppNumber = "+972500000000";
        await db.SaveChangesAsync();
        return new(business.Id, slug, token, item.GetProperty("id").GetString()!, date.ToString("yyyy-MM-dd"));
    }

    private Task<HttpResponseMessage> Send(HttpMethod method, string url, string token, object? body = null, string lang = "EN")
    {
        var req = new HttpRequestMessage(method, url) { Content = body is null ? null : JsonContent.Create(body, body.GetType()) };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        req.Headers.Add("X-Lang", lang);
        return Client.SendAsync(req);
    }

    private async Task<string> Book(Shop shop, string customerToken, string time = "09:00")
    {
        var resp = await Send(HttpMethod.Post, $"/api/{shop.Slug}/appointments", customerToken,
            new BookAppointmentRequest(shop.ItemId, shop.Date, time, "Dana", Phone, null, CustomerFamilyName: "Levi"));
        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        return (await resp.Content.ReadFromJsonAsync<BookAppointmentResponse>())!.AppointmentId;
    }

    private record Msg(string Kind, string Title, string Text, string Actions, string? Url, string? AppointmentId, bool Over);

    // Oldest first.
    private async Task<List<Msg>> Notices(string url, string token, string chatId, string lang)
    {
        var body = JsonDocument.Parse(await (await Send(HttpMethod.Get, url, token, lang: lang)).Content.ReadAsStringAsync()).RootElement;
        return body.EnumerateArray().Reverse().Where(n => n.GetProperty("chatId").GetString() == chatId).Select(n =>
            new Msg(n.GetProperty("kind").GetString()!, n.GetProperty("title").GetString()!, n.GetProperty("text").GetString()!,
                string.Join(",", n.GetProperty("actions").EnumerateArray().Select(a => a.GetString())), n.GetProperty("url").GetString(),
                n.GetProperty("appointmentId").GetString(), n.GetProperty("over").GetBoolean())).ToList();
    }
    private Task<List<Msg>> CustomerNotices(Shop shop, WhatsAppLoginResult c, string lang = "EN") => Notices("/api/customer/notifications", c.Token, shop.Slug, lang);
    private Task<List<Msg>> OwnerNotices(Shop shop, WhatsAppLoginResult c, string lang = "EN") => Notices("/api/admin/app-notifications", shop.Token, c.CustomerId, lang);

    private async Task<int> Unread(string url, string token) =>
        JsonDocument.Parse(await (await Send(HttpMethod.Get, url, token)).Content.ReadAsStringAsync()).RootElement.GetProperty("count").GetInt32();

    // Opening the app is what makes someone an app user.
    private Task OpenApp(WhatsAppLoginResult c) => Send(HttpMethod.Get, "/api/customer/chats/unread-count", c.Token);

    [Fact]
    public async Task BookMoveAndCancel_AreNotifications_EachSideInItsOwnWordsAndLanguage()
    {
        var shop = await SeedShop("notice-one");
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        var id = await Book(shop, dana.Token);

        var mine = Assert.Single(await CustomerNotices(shop, dana));
        Assert.Equal(("booked", "You are booked", "move,cancel", id), (mine.Kind, mine.Title, mine.Actions, mine.AppointmentId));
        Assert.Contains("Cut with Notice Shop", mine.Text);
        Assert.Contains("תספורת", Assert.Single(await CustomerNotices(shop, dana, "HE")).Text);
        var theirs = Assert.Single(await OwnerNotices(shop, dana));
        Assert.Equal("New booking", theirs.Title);
        Assert.Contains("Dana Levi booked Cut", theirs.Text);
        Assert.Equal(1, await Unread("/api/admin/app-chats/unread-count", shop.Token));
        Assert.Equal(0, await Unread("/api/customer/chats/unread-count", dana.Token));

        await Send(HttpMethod.Patch, $"/api/customer/appointments/{id}/reschedule", dana.Token, new { date = shop.Date, startTime = "11:00" });
        var after = await CustomerNotices(shop, dana);
        Assert.Equal(["booked", "customerMoved"], after.Select(m => m.Kind));
        Assert.Contains("at 09:00 to", after[1].Text);
        // Only the newest message about a booking has buttons.
        Assert.Equal(["", "move,cancel"], after.Select(m => m.Actions));

        await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", dana.Token);
        var last = (await CustomerNotices(shop, dana)).Last();
        Assert.Equal(("customerCancelled", "again", $"/{shop.Slug}/book?itemId={shop.ItemId}"), (last.Kind, last.Actions, last.Url));

        // None of it is in the chats, and opening the chat doesn't mark it as seen.
        async Task<JsonElement> Get(string url, string token) => JsonDocument.Parse(await (await Send(HttpMethod.Get, url, token)).Content.ReadAsStringAsync()).RootElement;
        Assert.Empty((await Get("/api/admin/app-chats", shop.Token)).EnumerateArray());
        Assert.Empty((await Get("/api/customer/chats", dana.Token)).EnumerateArray());
        Assert.Empty((await Get($"/api/customer/chats/{shop.Slug}/messages", dana.Token)).GetProperty("messages").EnumerateArray());
        await Send(HttpMethod.Post, $"/api/admin/app-chats/{dana.CustomerId}/read", shop.Token);
        Assert.Equal(3, await Unread("/api/admin/app-chats/unread-count", shop.Token));
        // What people write is, and it is all that the chat shows.
        await Send(HttpMethod.Post, $"/api/customer/chats/{shop.Slug}/messages", dana.Token, new { text = "Sorry" });
        Assert.Equal("Sorry", Assert.Single((await Get("/api/admin/app-chats", shop.Token)).EnumerateArray()).GetProperty("lastText").GetString());
        Assert.Single((await Get($"/api/admin/app-chats/{dana.CustomerId}/messages", shop.Token)).GetProperty("messages").EnumerateArray());

        // The answer is unread in the customer's chats and is no notification; reading one leaves the other.
        await Send(HttpMethod.Post, $"/api/admin/app-chats/{dana.CustomerId}/messages", shop.Token, new { text = "No problem" });
        await Send(HttpMethod.Post, "/api/customer/notifications/read", dana.Token);
        var row = Assert.Single((await Get("/api/customer/chats", dana.Token)).EnumerateArray());
        Assert.Equal(1, row.GetProperty("unread").GetInt32());
        Assert.Equal("No problem", row.GetProperty("lastText").GetString());
        var unread = await Get("/api/customer/chats/unread-count", dana.Token);
        Assert.Equal((1, 0), (unread.GetProperty("count").GetInt32(), unread.GetProperty("notices").GetInt32()));
        await Send(HttpMethod.Post, $"/api/customer/chats/{shop.Slug}/read", dana.Token);
        Assert.Equal(0, await Unread("/api/customer/chats/unread-count", dana.Token));
    }

    [Fact]
    public async Task Notifications_AreTheNewestOfEveryBusiness_AndNotOtherPeoples()
    {
        var one = await SeedShop("notice-list-a");
        var two = await SeedShop("notice-list-b");
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        var first = await Book(one, dana.Token);
        var second = await Book(two, dana.Token);
        await Send(HttpMethod.Patch, $"/api/admin/appointments/{first}/reschedule", one.Token, new { date = one.Date, startTime = "12:00" });

        async Task<JsonElement> Get(string url, string token, string lang = "EN") =>
            JsonDocument.Parse(await (await Send(HttpMethod.Get, url, token, lang: lang)).Content.ReadAsStringAsync()).RootElement;
        var list = (await Get("/api/customer/notifications", dana.Token)).EnumerateArray().ToList();
        Assert.Equal([("ownerMoved", one.Slug, true, first), ("booked", two.Slug, false, second), ("booked", one.Slug, false, first)],
            list.Select(n => (n.GetProperty("kind").GetString()!, n.GetProperty("chatId").GetString()!, n.GetProperty("isNew").GetBoolean(), n.GetProperty("appointmentId").GetString()!)));
        Assert.Contains("תספורת", (await Get("/api/customer/notifications", dana.Token, "HE"))[0].GetProperty("text").GetString());
        // Counted on Notifications, not in the chat's own row.
        Assert.Equal(1, (await Get("/api/customer/chats/unread-count", dana.Token)).GetProperty("notices").GetInt32());
        Assert.All((await Get("/api/customer/chats", dana.Token)).EnumerateArray(), c => Assert.Equal(0, c.GetProperty("unread").GetInt32()));

        var other = await LoginCustomerViaWhatsAppAsync("+972501250003");
        Assert.Empty((await Get("/api/customer/notifications", other.Token)).EnumerateArray());
        await Send(HttpMethod.Post, "/api/customer/notifications/read", other.Token);
        Assert.Equal(1, await Unread("/api/customer/chats/unread-count", dana.Token));
        await Send(HttpMethod.Post, "/api/customer/notifications/read", dana.Token);
        Assert.Equal(0, await Unread("/api/customer/chats/unread-count", dana.Token));
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Get, "/api/customer/notifications", one.Token)).StatusCode);

        // The owner's list: what the customer did, not what they did themselves, and only their own.
        var theirs = (await Get("/api/admin/app-notifications", one.Token)).EnumerateArray().ToList();
        Assert.Equal([("booked", dana.CustomerId, true)], theirs.Select(n => (n.GetProperty("kind").GetString()!, n.GetProperty("chatId").GetString()!, n.GetProperty("isNew").GetBoolean())));
        Assert.Contains("Dana Levi booked Cut", theirs[0].GetProperty("text").GetString());
        await Send(HttpMethod.Post, "/api/admin/app-notifications/read", two.Token);
        Assert.Equal(1, await Unread("/api/admin/app-chats/unread-count", one.Token));
        // A message waits for an answer in the chats.
        await Send(HttpMethod.Post, $"/api/customer/chats/{one.Slug}/messages", dana.Token, new { text = "Hi" });
        await Send(HttpMethod.Post, "/api/admin/app-notifications/read", one.Token);
        var left = await Get("/api/admin/app-chats/unread-count", one.Token);
        Assert.Equal((1, 0), (left.GetProperty("count").GetInt32(), left.GetProperty("notices").GetInt32()));

        // Which business was booked last is told by when, not by the appointment's own day.
        var mine = (await Get("/api/customer/appointments?filter=all", dana.Token)).EnumerateArray().ToDictionary(a => a.GetProperty("id").GetString()!, a => a.GetProperty("createdAt").GetDateTime());
        Assert.True(mine[second] > mine[first]);
    }

    // The website shows the same things, but reaches nobody while it is closed.
    [Theory]
    [InlineData(null, true)]
    [InlineData("web", false)]
    public async Task OnlyThePhoneAppMakesAnOwnerAnAppUser(string? client, bool app)
    {
        var shop = await SeedShop("notice-web");
        foreach (var url in new[] { "app-chats/unread-count", "app-chats", "app-notifications" })
        {
            var request = new HttpRequestMessage(HttpMethod.Get, $"/api/admin/{url}");
            request.Headers.Authorization = new("Bearer", shop.Token);
            if (client is not null) request.Headers.Add("X-Client", client);
            Assert.True((await Client.SendAsync(request)).IsSuccessStatusCode);
        }
        using var db = Db();
        Assert.Equal(app, db.Businesses.First(b => b.Id == shop.Id).AppSeenAt is not null);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ACancelRequest_IsDecidedFromNotifications(bool approve)
    {
        var shop = await SeedShop("notice-ask", whatsApp: true);
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        using (var db = Db())
        {
            var b = db.Businesses.First(x => x.Id == shop.Id);
            b.RequireApprovalOnCustomerCancel = true;
            b.CancelApprovalNotifyViaWhatsApp = true;
            b.CancelApprovalNotifyViaEmail = false;
            b.Phone = "+972501111111";
            db.SaveChanges();
        }
        await OpenApp(dana);
        await Unread("/api/admin/app-chats/unread-count", shop.Token);
        var id = await Book(shop, dana.Token);

        await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", dana.Token);
        using (var db = Db()) Assert.True(db.Appointments.First(a => a.Id == id).PendingCancellationApproval);
        Assert.Equal(("asksCancel", "decide"), ((await OwnerNotices(shop, dana)).Last().Kind, (await OwnerNotices(shop, dana)).Last().Actions));
        var asked = (await CustomerNotices(shop, dana)).Last();
        Assert.Equal(("You asked to cancel", ""), (asked.Title, asked.Actions));

        if (approve) await Send(HttpMethod.Patch, $"/api/admin/appointments/{id}", shop.Token, new { status = "CANCELLED" });
        else await Send(HttpMethod.Post, $"/api/admin/appointments/{id}/keep", shop.Token);
        var answer = (await CustomerNotices(shop, dana)).Last();
        Assert.Equal(approve ? ("cancelApproved", "again") : ("cancelDeclined", "move,cancel"), (answer.Kind, answer.Actions));
        Assert.Equal("", (await OwnerNotices(shop, dana)).First(m => m.Kind == "asksCancel").Actions);
        Assert.Equal(1, await Unread("/api/customer/chats/unread-count", dana.Token));
        // The customer uses the app, so nothing went to their WhatsApp. The owner chose to be asked there too.
        Assert.Equal("+972501111111", Assert.Single(Factory.WhatsAppSender.Sent).Phone);
    }

    [Fact]
    public async Task WhatTheOwnerDoes_IsANotification_AndOnWhatsAppOnlyForSomeoneWithoutTheApp()
    {
        var shop = await SeedShop("notice-owner", whatsApp: true);
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        var id = await Book(shop, dana.Token);
        Assert.Single(Factory.WhatsAppSender.Sent);

        await OpenApp(dana);
        await Send(HttpMethod.Patch, $"/api/admin/appointments/{id}/reschedule", shop.Token, new { date = shop.Date, startTime = "12:00" });
        Assert.Single(Factory.WhatsAppSender.Sent);
        var moved = (await CustomerNotices(shop, dana)).Last();
        Assert.Equal(("ownerMoved", "move,cancel"), (moved.Kind, moved.Actions));
        // The owner isn't told of what they did themselves.
        Assert.Equal("booked", Assert.Single(await OwnerNotices(shop, dana)).Kind);

        // Not opened for a long time: they'd never see the chat, so WhatsApp tells them again.
        using (var db = Db())
        {
            db.CustomerAccounts.First(a => a.Id == dana.CustomerId).AppSeenAt = DateTime.UtcNow.AddDays(-31);
            db.SaveChanges();
        }
        await Send(HttpMethod.Patch, $"/api/admin/appointments/{id}", shop.Token, new { status = "CANCELLED" });
        Assert.Equal(2, Factory.WhatsAppSender.Sent.Count);
        Assert.Equal("ownerCancelled", (await CustomerNotices(shop, dana)).Last().Kind);
    }

    [Fact]
    public async Task AReminder_AsksIfTheyAreComing_AndTheAnswerReachesTheOwner()
    {
        var shop = await SeedShop("notice-remind", whatsApp: true);
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        await OpenApp(dana);
        var id = await Book(shop, dana.Token, "17:00");

        for (var run = 0; run < 2; run++) await Send(HttpMethod.Get, "/api/cron/reminders", TestWebApplicationFactory.CronSecret);
        var reminder = Assert.Single(await CustomerNotices(shop, dana), m => m.Kind == "reminderTomorrow");
        Assert.Equal("coming,move,cancel", reminder.Actions);
        Assert.Empty(Factory.WhatsAppSender.Sent);
        using (var db = Db()) Assert.Equal("ASKED", db.Appointments.First(a => a.Id == id).AttendanceStatus);

        var other = await LoginCustomerViaWhatsAppAsync("+972501250002");
        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/attendance", other.Token)).StatusCode);
        for (var tap = 0; tap < 2; tap++)
            Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/attendance", dana.Token)).StatusCode);
        using (var db = Db()) Assert.Equal("CONFIRMED", db.Appointments.First(a => a.Id == id).AttendanceStatus);
        var said = Assert.Single(await OwnerNotices(shop, dana), m => m.Kind == "coming");
        Assert.Equal("Coming", said.Title);
        Assert.Equal("move,cancel", (await CustomerNotices(shop, dana)).Last().Actions);

        await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", dana.Token);
        Assert.Equal(HttpStatusCode.Conflict, (await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/attendance", dana.Token)).StatusCode);
    }

    [Fact]
    public async Task AFreedTime_IsOfferedInNotifications_UntilSomeoneTakesIt()
    {
        var shop = await SeedShop("notice-wait", whatsApp: true);
        var holder = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        var waiting = await LoginCustomerViaWhatsAppAsync("+972501250003", "Omar", "Nasser");
        await OpenApp(holder);
        await OpenApp(waiting);
        var id = await Book(shop, holder.Token);
        using (var db = Db())
        {
            db.Businesses.First(b => b.Id == shop.Id).WaitlistEnabled = true;
            db.WaitlistEntries.Add(new WaitlistEntry { AppointmentId = id, BusinessId = shop.Id, CustomerAccountId = waiting.CustomerId });
            db.SaveChanges();
        }

        await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", holder.Token);
        var offer = Assert.Single(await CustomerNotices(shop, waiting));
        Assert.Equal(("slotOpen", "take", $"/{shop.Slug}/book?itemId={shop.ItemId}&date={shop.Date}&time=09:00"), (offer.Kind, offer.Actions, offer.Url));
        // The freed booking was someone else's.
        Assert.Null(offer.AppointmentId);
        Assert.Empty(await OwnerNotices(shop, waiting));
        Assert.Empty(Factory.WhatsAppSender.Sent);

        await Book(shop, holder.Token);
        offer = Assert.Single(await CustomerNotices(shop, waiting));
        Assert.Equal(("", true), (offer.Actions, offer.Over));
    }

    [Fact]
    public async Task SomeoneWithoutAnAccount_StillGetsWhatsApp()
    {
        var shop = await SeedShop("notice-guest", whatsApp: true);
        await Send(HttpMethod.Post, "/api/admin/appointments", shop.Token,
            new { customerName = "Guest", customerPhone = "+972501250009", itemId = shop.ItemId, date = shop.Date, startTime = "10:00" });
        Assert.Single(Factory.WhatsAppSender.Sent);
        using var db = Db();
        Assert.Empty(db.AppChatMessages);
    }

    [Fact]
    public async Task ADocument_OpensFromAShortLivedAddress_OnlyItsOwnSideCanAskFor()
    {
        var shop = await SeedShop("notice-file");
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        var other = await LoginCustomerViaWhatsAppAsync("+972501250002");
        using var form = new MultipartFormDataContent { { new ByteArrayContent("%PDF-1.4 price list"u8.ToArray()), "file", "prices.pdf" } };
        var send = new HttpRequestMessage(HttpMethod.Post, $"/api/customer/chats/{shop.Slug}/attachment") { Content = form };
        send.Headers.Authorization = new AuthenticationHeaderValue("Bearer", dana.Token);
        Assert.Equal(HttpStatusCode.OK, (await Client.SendAsync(send)).StatusCode);
        string id;
        using (var db = Db()) id = db.ChatAttachments.Single().Id;

        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Get, $"/api/customer/chats/attachments/{id}/link", other.Token)).StatusCode);
        var link = await Send(HttpMethod.Get, $"/api/admin/app-chats/attachments/{id}/link", shop.Token);
        var path = JsonDocument.Parse(await link.Content.ReadAsStringAsync()).RootElement.GetProperty("path").GetString()!;
        var file = await Client.GetAsync(path);
        Assert.Equal("application/pdf", file.Content.Headers.ContentType!.MediaType);
        Assert.Equal(HttpStatusCode.NotFound, (await Client.GetAsync(path + "x")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Client.GetAsync($"/api/chat-files/{id}")).StatusCode);
    }
}
