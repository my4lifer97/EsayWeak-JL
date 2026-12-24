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

// The automatic messages in the app's chat (AppChatNotices): what WhatsApp told customers and
// owners about a booking, with buttons instead of replies.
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
        if (whatsApp)
        {
            business.WhatsAppNumber = "+972500000000";
            await db.SaveChangesAsync();
        }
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

    private async Task<List<Msg>> Chat(string url, string token, string lang = "EN")
    {
        var body = JsonDocument.Parse(await (await Send(HttpMethod.Get, url, token, lang: lang)).Content.ReadAsStringAsync()).RootElement;
        return body.GetProperty("messages").EnumerateArray().Select(m =>
        {
            var n = m.GetProperty("notice");
            return n.ValueKind == JsonValueKind.Null ? new Msg("", "", m.GetProperty("text").GetString()!, "", null, null, false)
                : new Msg(n.GetProperty("kind").GetString()!, n.GetProperty("title").GetString()!, m.GetProperty("text").GetString()!,
                    string.Join(",", n.GetProperty("actions").EnumerateArray().Select(a => a.GetString())), n.GetProperty("url").GetString(),
                    n.GetProperty("appointmentId").GetString(), n.GetProperty("over").GetBoolean());
        }).ToList();
    }
    private Task<List<Msg>> CustomerChat(Shop shop, WhatsAppLoginResult c, string lang = "EN") => Chat($"/api/customer/chats/{shop.Slug}/messages", c.Token, lang);
    private Task<List<Msg>> OwnerChat(Shop shop, WhatsAppLoginResult c, string lang = "EN") => Chat($"/api/admin/app-chats/{c.CustomerId}/messages", shop.Token, lang);

    private async Task<int> Unread(string url, string token) =>
        JsonDocument.Parse(await (await Send(HttpMethod.Get, url, token)).Content.ReadAsStringAsync()).RootElement.GetProperty("count").GetInt32();

    // Opening the app is what makes someone an app user.
    private Task OpenApp(WhatsAppLoginResult c) => Send(HttpMethod.Get, "/api/customer/chats/unread-count", c.Token);

    [Fact]
    public async Task BookMoveAndCancel_AreInTheChat_EachSideInItsOwnWordsAndLanguage()
    {
        var shop = await SeedShop("notice-one");
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        var id = await Book(shop, dana.Token);

        var mine = Assert.Single(await CustomerChat(shop, dana));
        Assert.Equal(("booked", "You are booked", "move,cancel", id), (mine.Kind, mine.Title, mine.Actions, mine.AppointmentId));
        Assert.Contains("Cut with Notice Shop", mine.Text);
        Assert.Contains("תספורת", Assert.Single(await CustomerChat(shop, dana, "HE")).Text);
        var theirs = Assert.Single(await OwnerChat(shop, dana));
        Assert.Equal("New booking", theirs.Title);
        Assert.Contains("Dana Levi booked Cut", theirs.Text);
        Assert.Equal(1, await Unread("/api/admin/app-chats/unread-count", shop.Token));
        Assert.Equal(0, await Unread("/api/customer/chats/unread-count", dana.Token));

        await Send(HttpMethod.Patch, $"/api/customer/appointments/{id}/reschedule", dana.Token, new { date = shop.Date, startTime = "11:00" });
        var after = await CustomerChat(shop, dana);
        Assert.Equal(["booked", "customerMoved"], after.Select(m => m.Kind));
        Assert.Contains("at 09:00 to", after[1].Text);
        // Only the newest message about a booking has buttons.
        Assert.Equal(["", "move,cancel"], after.Select(m => m.Actions));

        await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", dana.Token);
        var last = (await CustomerChat(shop, dana)).Last();
        Assert.Equal(("customerCancelled", "again", $"/{shop.Slug}/book?itemId={shop.ItemId}"), (last.Kind, last.Actions, last.Url));

        var list = JsonDocument.Parse(await (await Send(HttpMethod.Get, "/api/admin/app-chats", shop.Token)).Content.ReadAsStringAsync()).RootElement;
        Assert.Contains("Dana Levi cancelled Cut", list[0].GetProperty("lastText").GetString());
        Assert.Equal(3, list[0].GetProperty("unread").GetInt32());
        var customerList = JsonDocument.Parse(await (await Send(HttpMethod.Get, "/api/customer/chats", dana.Token)).Content.ReadAsStringAsync()).RootElement;
        Assert.StartsWith("Booking cancelled", customerList[0].GetProperty("lastText").GetString());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ACancelRequest_IsDecidedFromTheChat(bool approve)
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
        Assert.Equal(("asksCancel", "decide"), ((await OwnerChat(shop, dana)).Last().Kind, (await OwnerChat(shop, dana)).Last().Actions));
        var asked = (await CustomerChat(shop, dana)).Last();
        Assert.Equal(("You asked to cancel", ""), (asked.Title, asked.Actions));

        if (approve) await Send(HttpMethod.Patch, $"/api/admin/appointments/{id}", shop.Token, new { status = "CANCELLED" });
        else await Send(HttpMethod.Post, $"/api/admin/appointments/{id}/keep", shop.Token);
        var answer = (await CustomerChat(shop, dana)).Last();
        Assert.Equal(approve ? ("cancelApproved", "again") : ("cancelDeclined", "move,cancel"), (answer.Kind, answer.Actions));
        Assert.Equal("", (await OwnerChat(shop, dana)).First(m => m.Kind == "asksCancel").Actions);
        Assert.Equal(1, await Unread("/api/customer/chats/unread-count", dana.Token));
        // Both use the app: WhatsApp stayed quiet the whole way, linked number or not.
        Assert.Empty(Factory.WhatsAppSender.Sent);
    }

    [Fact]
    public async Task WhatTheOwnerDoes_IsInTheChat_AndOnWhatsAppOnlyForSomeoneWithoutTheApp()
    {
        var shop = await SeedShop("notice-owner", whatsApp: true);
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        var id = await Book(shop, dana.Token);
        Assert.Single(Factory.WhatsAppSender.Sent);

        await OpenApp(dana);
        await Send(HttpMethod.Patch, $"/api/admin/appointments/{id}/reschedule", shop.Token, new { date = shop.Date, startTime = "12:00" });
        Assert.Single(Factory.WhatsAppSender.Sent);
        var moved = (await CustomerChat(shop, dana)).Last();
        Assert.Equal(("ownerMoved", "move,cancel"), (moved.Kind, moved.Actions));
        Assert.Equal("You moved a booking", (await OwnerChat(shop, dana)).Last().Title);

        // Not opened for a long time: they'd never see the chat, so WhatsApp tells them again.
        using (var db = Db())
        {
            db.CustomerAccounts.First(a => a.Id == dana.CustomerId).AppSeenAt = DateTime.UtcNow.AddDays(-31);
            db.SaveChanges();
        }
        await Send(HttpMethod.Patch, $"/api/admin/appointments/{id}", shop.Token, new { status = "CANCELLED" });
        Assert.Equal(2, Factory.WhatsAppSender.Sent.Count);
        Assert.Equal("ownerCancelled", (await CustomerChat(shop, dana)).Last().Kind);
    }

    [Fact]
    public async Task AReminder_AsksIfTheyAreComing_AndTheAnswerReachesTheOwner()
    {
        var shop = await SeedShop("notice-remind", whatsApp: true);
        var dana = await LoginCustomerViaWhatsAppAsync(Phone, "Dana", "Levi");
        await OpenApp(dana);
        var id = await Book(shop, dana.Token, "17:00");

        for (var run = 0; run < 2; run++) await Send(HttpMethod.Get, "/api/cron/reminders", TestWebApplicationFactory.CronSecret);
        var reminder = Assert.Single(await CustomerChat(shop, dana), m => m.Kind == "reminderTomorrow");
        Assert.Equal("coming,move,cancel", reminder.Actions);
        Assert.Empty(Factory.WhatsAppSender.Sent);
        using (var db = Db()) Assert.Equal("ASKED", db.Appointments.First(a => a.Id == id).AttendanceStatus);

        var other = await LoginCustomerViaWhatsAppAsync("+972501250002");
        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/attendance", other.Token)).StatusCode);
        for (var tap = 0; tap < 2; tap++)
            Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/attendance", dana.Token)).StatusCode);
        using (var db = Db()) Assert.Equal("CONFIRMED", db.Appointments.First(a => a.Id == id).AttendanceStatus);
        var said = Assert.Single(await OwnerChat(shop, dana), m => m.Kind == "coming");
        Assert.Equal("Coming", said.Title);
        Assert.Equal("move,cancel", (await CustomerChat(shop, dana)).Last().Actions);

        await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/cancel", dana.Token);
        Assert.Equal(HttpStatusCode.Conflict, (await Send(HttpMethod.Post, $"/api/customer/appointments/{id}/attendance", dana.Token)).StatusCode);
    }

    [Fact]
    public async Task AFreedTime_IsOfferedInTheChat_UntilSomeoneTakesIt()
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
        var offer = Assert.Single(await CustomerChat(shop, waiting));
        Assert.Equal(("slotOpen", "take", $"/{shop.Slug}/book?itemId={shop.ItemId}&date={shop.Date}&time=09:00"), (offer.Kind, offer.Actions, offer.Url));
        // The freed booking was someone else's.
        Assert.Null(offer.AppointmentId);
        Assert.Contains("Omar Nasser", Assert.Single(await OwnerChat(shop, waiting)).Text);
        Assert.Empty(Factory.WhatsAppSender.Sent);

        await Book(shop, holder.Token);
        offer = Assert.Single(await CustomerChat(shop, waiting));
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
        using (var talk = Db())
        {
            talk.AppChatTalks.Add(new AppChatTalk { BusinessId = shop.Id, CustomerAccountId = dana.CustomerId, OpenUntil = DateTime.UtcNow.AddHours(1) });
            await talk.SaveChangesAsync();
        }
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
