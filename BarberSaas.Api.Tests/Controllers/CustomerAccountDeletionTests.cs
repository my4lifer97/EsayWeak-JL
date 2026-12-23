using System.Net;
using System.Net.Http.Json;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// DELETE /api/customer/account (Google Play's in-app account deletion requirement).
public class CustomerAccountDeletionTests : IntegrationTestBase
{
    // A business where the customer has a finished appointment, a review and a follow.
    private async Task<(string BusinessId, string CustomerRowId, string AppointmentId)> SeedHistoryAsync(string accountId, string phone, int rating)
    {
        using var db = Db();
        var business = new Business { Name = "Shop", Email = $"{Guid.NewGuid():N}@del.test", Slug = $"del-{Guid.NewGuid():N}" };
        db.Businesses.Add(business);
        var item = new Item { BusinessId = business.Id, NameEn = "Cut", NameAr = "Cut", NameHe = "Cut", DurationMinutes = 30, Price = 10 };
        db.Items.Add(item);
        var customer = new Customer { BusinessId = business.Id, CustomerAccountId = accountId, Name = "Del", FamilyName = "Me", Phone = phone };
        db.Customers.Add(customer);
        var appointment = new Appointment
        {
            BusinessId = business.Id, CustomerId = customer.Id, ItemId = item.Id,
            Date = AppClock.Now.Date.AddDays(-3), StartTime = "10:00", EndTime = "10:30",
        };
        db.Appointments.Add(appointment);
        db.Reviews.Add(new Review { BusinessId = business.Id, CustomerAccountId = accountId, AppointmentId = appointment.Id, Rating = rating });
        db.Follows.Add(new Follow { BusinessId = business.Id, CustomerAccountId = accountId });
        business.RatingCount = 1;
        business.RatingAverage = rating;
        await db.SaveChangesAsync();
        return (business.Id, customer.Id, appointment.Id);
    }

    [Fact]
    public async Task Delete_RemovesTheCustomersDataAndKeepsTheBusinessRecords()
    {
        var login = await LoginCustomerViaWhatsAppAsync("+972501110001");
        var (businessId, customerRowId, appointmentId) = await SeedHistoryAsync(login.CustomerId, login.Phone, 4);
        Authorize(Client, login.Token);

        var resp = await Client.DeleteAsync("/api/customer/account");

        Assert.Equal(HttpStatusCode.NoContent, resp.StatusCode);
        using var db = Db();
        Assert.False(await db.CustomerAccounts.AnyAsync(a => a.Id == login.CustomerId));
        Assert.False(await db.Reviews.AnyAsync(r => r.CustomerAccountId == login.CustomerId));
        Assert.False(await db.Follows.AnyAsync(f => f.CustomerAccountId == login.CustomerId));
        Assert.False(await db.WhatsAppBookingTokens.AnyAsync(t => t.Phone == login.Phone));
        Assert.False(await db.ActivityLogs.AnyAsync(l => l.CustomerAccountId == login.CustomerId));

        // The business keeps its customer row (detached) and the appointment.
        var customerRow = await db.Customers.SingleAsync(c => c.Id == customerRowId);
        Assert.Null(customerRow.CustomerAccountId);
        Assert.True(await db.Appointments.AnyAsync(a => a.Id == appointmentId));

        // The rating no longer counts the deleted review.
        var business = await db.Businesses.SingleAsync(b => b.Id == businessId);
        Assert.Equal(0, business.RatingCount);
        Assert.Equal(0d, business.RatingAverage);
    }

    [Fact]
    public async Task Delete_TheOldTokenStopsWorking()
    {
        var login = await LoginCustomerViaWhatsAppAsync("+972501110002");
        Authorize(Client, login.Token);
        Assert.Equal(HttpStatusCode.OK, (await Client.GetAsync("/api/customer/appointments")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await Client.DeleteAsync("/api/customer/account")).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await Client.GetAsync("/api/customer/appointments")).StatusCode);
        // A write with the stale token is refused too, without an activity row for the missing account.
        var follow = await Client.PostAsJsonAsync("/api/businesses/anything/follow", new { });
        Assert.Equal(HttpStatusCode.Unauthorized, follow.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Client.DeleteAsync("/api/customer/account")).StatusCode);
    }

    [Fact]
    public async Task Delete_SamePhoneCanSignInAgainAsANewEmptyAccount()
    {
        var first = await LoginCustomerViaWhatsAppAsync("+972501110003");
        Authorize(Client, first.Token);
        await Client.DeleteAsync("/api/customer/account");

        var second = await LoginCustomerViaWhatsAppAsync("+972501110003");

        Assert.NotEqual(first.CustomerId, second.CustomerId);
        Authorize(Client, second.Token);
        Assert.Equal(HttpStatusCode.OK, (await Client.GetAsync("/api/customer/appointments")).StatusCode);
    }

    [Fact]
    public async Task Delete_WithoutACustomerToken_Returns401()
    {
        var resp = await Client.DeleteAsync("/api/customer/account");
        Assert.Equal(HttpStatusCode.Unauthorized, resp.StatusCode);
    }

    [Fact]
    public async Task Delete_OtherCustomersAreUntouched()
    {
        var keep = await LoginCustomerViaWhatsAppAsync("+972501110004");
        var (businessId, _, _) = await SeedHistoryAsync(keep.CustomerId, keep.Phone, 5);
        var gone = await LoginCustomerViaWhatsAppAsync("+972501110005");
        Authorize(Client, gone.Token);

        await Client.DeleteAsync("/api/customer/account");

        using var db = Db();
        Assert.True(await db.CustomerAccounts.AnyAsync(a => a.Id == keep.CustomerId));
        Assert.True(await db.Reviews.AnyAsync(r => r.CustomerAccountId == keep.CustomerId));
        Assert.Equal(1, (await db.Businesses.SingleAsync(b => b.Id == businessId)).RatingCount);
    }
}
