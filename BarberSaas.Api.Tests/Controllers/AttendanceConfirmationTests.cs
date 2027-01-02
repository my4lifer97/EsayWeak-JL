using System.Net.Http.Headers;
using System.Net.Http.Json;
using BarberSaas.Api.Controllers;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// The day-before reminder on WhatsApp. The app's "are you coming?" button is in AppChatNoticeTests.
public class AttendanceConfirmationTests : IntegrationTestBase
{
    private record RegisterResponse(string? DevCode);

    private async Task<(string BusinessId, string Token, string AppointmentId)> Seed(string slug, string phone)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Shop", email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var verify = await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code));
        var token = (await verify.Content.ReadFromJsonAsync<LoginResponse>())!.Token;

        using var db = Db();
        var business = await db.Businesses.SingleAsync(b => b.Slug == slug);
        business.WhatsAppNumber = "+15559990000";
        var item = new Item { BusinessId = business.Id, NameEn = "Haircut", NameAr = "قص شعر", NameHe = "תספורת", DurationMinutes = 30 };
        var customer = new Customer { BusinessId = business.Id, Name = "Dana", FamilyName = "Cohen", Phone = phone };
        var appointment = new Appointment
        {
            BusinessId = business.Id, CustomerId = customer.Id, ItemId = item.Id,
            Date = AppClock.Now.AddDays(1).Date, StartTime = "10:00", EndTime = "10:30", Status = AppointmentStatus.CONFIRMED,
        };
        db.Items.Add(item);
        db.Customers.Add(customer);
        db.Appointments.Add(appointment);
        await db.SaveChangesAsync();
        return (business.Id, token, appointment.Id);
    }

    private async Task RunReminders()
    {
        Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", TestWebApplicationFactory.CronSecret);
        await Client.GetAsync("/api/cron/reminders");
        Client.DefaultRequestHeaders.Authorization = null;
    }

    // Nobody reads replies to the number any more, so the message doesn't ask for one.
    [Fact]
    public async Task DayBeforeReminder_AsksForNoReply()
    {
        var (businessId, _, appointmentId) = await Seed("attend-plain", "+15553330001");

        await RunReminders();

        var sent = Assert.Single(Factory.WhatsAppSender.Sent, s => s.BusinessId == businessId);
        Assert.Contains("To edit or cancel", sent.Message);
        Assert.DoesNotContain("Reply", sent.Message);
        using var db = Db();
        var appointment = await db.Appointments.SingleAsync(a => a.Id == appointmentId);
        Assert.True(appointment.ReminderSent);
        Assert.Null(appointment.AttendanceStatus);
    }

    // QA run 6 ST-3: two overlapping runs both sent every reminder. The second run happens while
    // the first is in the middle of its send (SQLite can't run two truly parallel requests).
    [Fact]
    public async Task OverlappingReminderRuns_SendEachReminderOnce()
    {
        var (businessId, _, _) = await Seed("attend-overlap", "+15553330025");
        using var second = Factory.CreateClient();
        second.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", TestWebApplicationFactory.CronSecret);
        Factory.WhatsAppSender.OnSend = async () =>
        {
            Factory.WhatsAppSender.OnSend = null;
            await second.GetAsync("/api/cron/reminders");
        };
        try
        {
            await RunReminders();
        }
        finally
        {
            Factory.WhatsAppSender.OnSend = null;
        }

        Assert.Single(Factory.WhatsAppSender.Sent, s => s.BusinessId == businessId);
    }
}
