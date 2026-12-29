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

// What only the mobile app's screens ask the server for.
public class AppScreensTests : IntegrationTestBase
{
    private record RegisterResponse(string? DevCode);

    private async Task<(string Id, string Token)> SeedOwner(string slug)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("App Shop", email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var verify = await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code));
        var token = (await verify.Content.ReadFromJsonAsync<LoginResponse>())!.Token;
        using var db = Db();
        return (await db.Businesses.Where(b => b.Slug == slug).Select(b => b.Id).FirstAsync(), token);
    }

    private async Task<(HttpStatusCode Status, JsonElement Body)> Get(string url, string? token = null)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, url);
        if (token is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var resp = await Client.SendAsync(req);
        var text = await resp.Content.ReadAsStringAsync();
        return (resp.StatusCode, text.StartsWith('{') ? JsonDocument.Parse(text).RootElement : default);
    }

    [Fact]
    public async Task OneAppointment_OpensForItsOwnerOnly()
    {
        var (businessId, owner) = await SeedOwner("app-one");
        var (_, otherOwner) = await SeedOwner("app-other");
        string id;
        using (var db = Db())
        {
            var customer = new Customer { BusinessId = businessId, Name = "Dana", FamilyName = "Levi", Phone = "+972501240001" };
            var item = new Item { BusinessId = businessId, NameEn = "Haircut", NameAr = "قص شعر", NameHe = "תספורת", DurationMinutes = 30, Price = 80 };
            var appointment = new Appointment
            {
                BusinessId = businessId, Customer = customer, Item = item,
                Date = AppClock.Now.Date.AddDays(3), StartTime = "10:00", EndTime = "10:30", Notes = "Short",
            };
            db.Add(appointment);
            await db.SaveChangesAsync();
            id = appointment.Id;
        }

        var (status, body) = await Get($"/api/admin/appointments/{id}", owner);
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("Levi", body.GetProperty("customer").GetProperty("familyName").GetString());
        Assert.Equal("10:00", body.GetProperty("startTime").GetString());
        Assert.Equal("CONFIRMED", body.GetProperty("status").GetString());

        Assert.Equal(HttpStatusCode.NotFound, (await Get($"/api/admin/appointments/{id}", otherOwner)).Status);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Get($"/api/admin/appointments/{id}")).Status);
    }

    [Fact]
    public async Task Customers_CountVisitsAndStayWithTheirOwnBusiness()
    {
        var (businessId, owner) = await SeedOwner("app-customers");
        var (_, otherOwner) = await SeedOwner("app-customers-other");
        var today = AppClock.Now.Date;
        string dana;
        using (var db = Db())
        {
            var item = new Item { BusinessId = businessId, NameEn = "Massage", NameAr = "مساج", NameHe = "עיסוי", DurationMinutes = 30, Price = 80 };
            var customer = new Customer { BusinessId = businessId, Name = "Dana", FamilyName = "Levi", Phone = "+972501240011" };
            Appointment Booking(int day, AppointmentStatus status, bool carrier = false) => new()
            {
                BusinessId = businessId, Customer = customer, Item = item, Status = status, IsWaitlistCarrier = carrier,
                Date = today.AddDays(day), StartTime = "10:00", EndTime = "10:30",
            };
            db.AddRange(Booking(-9, AppointmentStatus.COMPLETED), Booking(-2, AppointmentStatus.CONFIRMED), Booking(-1, AppointmentStatus.CANCELLED),
                Booking(1, AppointmentStatus.CONFIRMED, carrier: true), Booking(4, AppointmentStatus.CONFIRMED), Booking(8, AppointmentStatus.CONFIRMED));
            db.Add(new Customer { BusinessId = businessId, Name = "Avi", FamilyName = "Bar", Phone = "+972501240012" });
            await db.SaveChangesAsync();
            dana = customer.Id;
        }

        async Task<JsonElement> List(string url, string token)
        {
            var req = new HttpRequestMessage(HttpMethod.Get, url);
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            return await (await Client.SendAsync(req)).Content.ReadFromJsonAsync<JsonElement>();
        }

        var customers = await List("/api/admin/customers", owner);
        Assert.Equal(["Dana", "Avi"], customers.EnumerateArray().Select(c => c.GetProperty("name").GetString()));
        Assert.Equal(2, customers[0].GetProperty("visits").GetInt32());
        Assert.Equal(today.AddDays(-2).ToString("yyyy-MM-dd"), customers[0].GetProperty("lastVisit").GetString());
        Assert.Equal(today.AddDays(4).ToString("yyyy-MM-dd"), customers[0].GetProperty("nextVisit").GetString());
        Assert.Equal(0, customers[1].GetProperty("visits").GetInt32());
        Assert.Equal(JsonValueKind.Null, customers[1].GetProperty("lastVisit").ValueKind);

        Assert.Equal(5, (await List($"/api/admin/appointments?filter=all&customerId={dana}", owner)).GetArrayLength());

        Assert.Equal(0, (await List("/api/admin/customers", otherOwner)).GetArrayLength());
        Assert.Equal(0, (await List($"/api/admin/appointments?filter=all&customerId={dana}", otherOwner)).GetArrayLength());
    }

    [Fact]
    public async Task BusinessInfo_SaysItsTypeAndHowManyFollow()
    {
        var (businessId, _) = await SeedOwner("app-info");
        var customer = await LoginCustomerViaWhatsAppAsync("+972501240002");
        using (var db = Db())
        {
            var type = new BusinessTypeDefinition { Key = "barber", DisplayNameEn = "Barber Shop" };
            db.BusinessTypeDefinitions.Add(type);
            (await db.Businesses.FindAsync(businessId))!.BusinessTypeId = type.Id;
            db.Follows.Add(new Follow { BusinessId = businessId, CustomerAccountId = customer.CustomerId });
            await db.SaveChangesAsync();
        }

        var business = (await Get("/api/app-info/info")).Body;
        Assert.Equal("barber", business.GetProperty("businessTypeKey").GetString());
        Assert.Equal(1, business.GetProperty("followerCount").GetInt32());
    }
}
