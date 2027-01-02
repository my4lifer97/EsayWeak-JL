using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using BarberSaas.Api.Controllers;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

public class QaRun10Tests : IntegrationTestBase
{
    private const string Phone = "+15551010001";
    private record RegisterResponse(string? DevCode);

    private async Task<(string BusinessId, string Slug, string Token, string ItemId)> SeedBusiness(string slug, bool verified = true)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Shop", email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var token = "";
        if (verified)
        {
            var verify = await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code));
            token = (await verify.Content.ReadFromJsonAsync<LoginResponse>())!.Token;
        }

        using var db = Db();
        var business = await db.Businesses.SingleAsync(b => b.Slug == slug);
        business.WhatsAppNumber = "+15559990000";
        var item = new Item { BusinessId = business.Id, NameEn = "Haircut", NameAr = "قص شعر", NameHe = "תספורת", DurationMinutes = 30 };
        db.Items.Add(item);
        await db.SaveChangesAsync();
        return (business.Id, slug, token, item.Id);
    }

    private async Task<string> AddAppointment(string businessId, string itemId, string start, int days = 1)
    {
        using var db = Db();
        var customer = await db.Customers.FirstOrDefaultAsync(c => c.BusinessId == businessId && c.Phone == Phone);
        if (customer is null)
        {
            customer = new Customer { BusinessId = businessId, Name = "Dana", FamilyName = "Cohen", Phone = Phone };
            db.Customers.Add(customer);
        }
        var appointment = new Appointment
        {
            BusinessId = businessId, CustomerId = customer.Id, ItemId = itemId, Date = AppClock.Now.AddDays(days).Date,
            StartTime = start, EndTime = AvailabilityService.AddMinutes(start, 30), Status = AppointmentStatus.CONFIRMED,
        };
        db.Appointments.Add(appointment);
        await db.SaveChangesAsync();
        return appointment.Id;
    }

    private async Task<(string BusinessId, string AppointmentId)> SeedAsked()
    {
        var (businessId, _, _, itemId) = await SeedBusiness("q10-" + Guid.NewGuid().ToString("N")[..8]);
        var appointmentId = await AddAppointment(businessId, itemId, "10:00");
        await RunReminders();
        return (businessId, appointmentId);
    }

    private async Task RunReminders()
    {
        Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", TestWebApplicationFactory.CronSecret);
        await Client.GetAsync("/api/cron/reminders");
        Client.DefaultRequestHeaders.Authorization = null;
    }

    private async Task<Appointment> Load(string id)
    {
        using var db = Db();
        return await db.Appointments.SingleAsync(a => a.Id == id);
    }

    // OWN-54
    [Theory]
    [InlineData(null, "Dana", "abc", HttpStatusCode.BadRequest)]
    [InlineData("nobody", null, null, HttpStatusCode.NotFound)]
    public async Task OwnerBooking_OnATakenSlot_AnswersTheCustomerError(string? customerId, string? name, string? phone, HttpStatusCode expected)
    {
        var (_, _, token, itemId) = await SeedBusiness("q10-input");
        Authorize(Client, token);
        var date = NextMonday();
        await Client.PostAsJsonAsync("/api/admin/appointments", new { itemId, date, startTime = "10:00", customerName = "First", customerPhone = "+15551010002" });

        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new { itemId, date, startTime = "10:00", customerId, customerName = name, customerPhone = phone });

        Assert.Equal(expected, resp.StatusCode);
    }

    private static string NextMonday()
    {
        var day = AppClock.Now.Date.AddDays(1);
        while (day.DayOfWeek != DayOfWeek.Monday) day = day.AddDays(1);
        return day.ToString("yyyy-MM-dd");
    }

    // OWN-55
    [Fact]
    public async Task Settings_CleansCityAddressDescriptionAndMapLink()
    {
        var (businessId, _, token, _) = await SeedBusiness("q10-settings");
        Authorize(Client, token);

        var resp = await Client.PatchAsJsonAsync("/api/admin/settings", new
        {
            city = "Tel​\nAviv‮",
            addressLine = "  Herzl\t1 ",
            description = "a​b‮",
            mapUrl = "https://x.co/​map",
        });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        using var db = Db();
        var business = await db.Businesses.SingleAsync(b => b.Id == businessId);
        Assert.Equal("Tel Aviv", business.City);
        Assert.Equal("Herzl 1", business.AddressLine);
        Assert.Equal("ab", business.Description);
        Assert.Equal("https://x.co/map", business.MapUrl);
    }

    // OWN-56
    [Fact]
    public async Task SaveWorkingHours_NullElement_Is400()
    {
        var (_, _, token, _) = await SeedBusiness("q10-null");
        Authorize(Client, token);

        var resp = await Client.PostAsync("/api/admin/schedule", new StringContent("[null]", System.Text.Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    // PUB-50
    [Fact]
    public async Task CustomerNotesEdit_IsCleaned()
    {
        var (businessId, _, _, itemId) = await SeedBusiness("q10-notes");
        var appointmentId = await AddAppointment(businessId, itemId, "10:00");
        Authorize(Client, (await LoginCustomerViaWhatsAppAsync(Phone)).Token);
        using (var db = Db())
        {
            var customer = await db.Customers.SingleAsync(c => c.Phone == Phone);
            customer.CustomerAccountId = (await db.CustomerAccounts.SingleAsync(a => a.Phone == Phone)).Id;
            await db.SaveChangesAsync();
        }

        var resp = await Client.PatchAsJsonAsync($"/api/customer/appointments/{appointmentId}/notes", new { notes = "a​b‮" });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("ab", (await Load(appointmentId)).Notes);
    }

    // PUB-51
    [Fact]
    public async Task UnverifiedBusiness_LooksLikeAnUnknownSlug()
    {
        var (_, slug, _, itemId) = await SeedBusiness("q10-unverified", verified: false);

        var known = await Client.GetAsync($"/api/{slug}/availability?itemId={itemId}&date={NextMonday()}");
        var unknown = await Client.GetAsync($"/api/q10-nothing-here/availability?itemId={itemId}&date={NextMonday()}");

        Assert.Equal(HttpStatusCode.NotFound, known.StatusCode);
        Assert.Equal(await unknown.Content.ReadAsStringAsync(), await known.Content.ReadAsStringAsync());
    }

    // OWN-50
    [Fact]
    public async Task Deadlock_WrappedByEf_Is409()
    {
        var handler = new GlobalExceptionHandler(NullLogger<GlobalExceptionHandler>.Instance, new FakeEnv());
        var ctx = new DefaultHttpContext();
        ctx.Response.Body = new MemoryStream();
        var deadlock = new PostgresException("deadlock detected", "ERROR", "ERROR", "40P01");

        await handler.TryHandleAsync(ctx, new InvalidOperationException("transient failure", new DbUpdateException("save", deadlock)), CancellationToken.None);

        Assert.Equal(StatusCodes.Status409Conflict, ctx.Response.StatusCode);
    }

    private class FakeEnv : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Production";
        public string ApplicationName { get; set; } = "test";
        public string ContentRootPath { get; set; } = "";
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } = null!;
    }
}
