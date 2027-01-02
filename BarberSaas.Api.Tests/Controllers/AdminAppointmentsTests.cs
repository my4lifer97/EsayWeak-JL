using BarberSaas.Api.Services;
using System.Net;
using System.Net.Http.Json;
using BarberSaas.Api.Controllers;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// The business no longer manually marks appointments "Completed" — the system computes that
// automatically once an appointment's end time has passed (AppointmentStatusHelper).
public class AdminAppointmentsTests : IntegrationTestBase
{
    private record RegisterResponse(string? DevCode);

    private async Task<string> RegisterAndLoginBusiness(string email, string slug)
    {
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Business", email, "password123", slug, AcceptedTerms: true));
        var registerBody = await register.Content.ReadFromJsonAsync<RegisterResponse>();
        var verify = await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, registerBody!.DevCode!));
        var body = await verify.Content.ReadFromJsonAsync<LoginResponse>();
        return body!.Token;
    }

    private async Task<(string BusinessId, string AppointmentId)> SeedPastConfirmedAppointment(string businessToken, string slug)
    {
        Authorize(Client, businessToken);
        var serviceResp = await Client.PostAsJsonAsync("/api/admin/items", new CreateItemRequest("Cut", "Cut", "Cut", 30, 20m));
        var service = await serviceResp.Content.ReadFromJsonAsync<ItemDto>();
        Client.DefaultRequestHeaders.Authorization = null;

        using var db = Db();
        var business = db.Businesses.First(b => b.Slug == slug);
        var customer = new Customer { BusinessId = business.Id, Name = "Past Customer", Phone = "+15559990001" };
        db.Customers.Add(customer);
        db.Appointments.Add(new Appointment
        {
            BusinessId = business.Id,
            CustomerId = customer.Id,
            ItemId = service!.Id,
            // Local, not UTC -- Appointment.Date is the business's local wall-clock calendar
            // date everywhere else in this app (see AdminController.GetDashboard's own comment);
            // seeding with UtcNow.Date could land on a different calendar day than "yesterday"
            // when the two clocks straddle midnight, pushing this appointment out of the week
            // window the dashboard assertions below expect it in.
            Date = AppClock.Now.Date.AddDays(-1),
            StartTime = "10:00",
            EndTime = "10:30",
            Status = AppointmentStatus.CONFIRMED,
        });
        db.SaveChanges();
        var appt = db.Appointments.First(a => a.BusinessId == business.Id);
        return (business.Id, appt.Id);
    }

    [Fact]
    public async Task PastConfirmedAppointment_ShowsAsCompletedInAppointmentsList()
    {
        var slug = "past-appt-shop";
        var token = await RegisterAndLoginBusiness("past-appt@example.com", slug);
        await SeedPastConfirmedAppointment(token, slug);

        Authorize(Client, token);
        var appointments = await Client.GetFromJsonAsync<List<DashboardAppointmentDto>>("/api/admin/appointments?filter=all");

        var appt = Assert.Single(appointments!);
        Assert.Equal("COMPLETED", appt.Status);
    }

    [Fact]
    public async Task PastConfirmedAppointment_ShowsAsCompletedOnDashboard()
    {
        var slug = "past-dash-shop";
        var token = await RegisterAndLoginBusiness("past-dash@example.com", slug);
        await SeedPastConfirmedAppointment(token, slug);

        Authorize(Client, token);
        // "Yesterday" is in week=0's Sun-Sat window unless today is Sunday, in which case it
        // falls in week=-1 instead — check both rather than assume which one.
        var thisWeek = await Client.GetFromJsonAsync<List<DashboardAppointmentDto>>("/api/admin/dashboard?week=0");
        var lastWeek = await Client.GetFromJsonAsync<List<DashboardAppointmentDto>>("/api/admin/dashboard?week=-1");

        Assert.Contains(thisWeek!.Concat(lastWeek!), a => a.Status == "COMPLETED");
    }

    [Fact]
    public async Task UpdateStatus_RejectsAnythingOtherThanCancelled()
    {
        var slug = "reject-complete-shop";
        var token = await RegisterAndLoginBusiness("reject-complete@example.com", slug);
        var (_, appointmentId) = await SeedPastConfirmedAppointment(token, slug);

        Authorize(Client, token);
        var resp = await Client.PatchAsJsonAsync($"/api/admin/appointments/{appointmentId}", new { status = "COMPLETED" });

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task UpdateStatus_StillAllowsCancelling()
    {
        var slug = "allow-cancel-shop";
        var token = await RegisterAndLoginBusiness("allow-cancel@example.com", slug);
        var (_, appointmentId) = await SeedPastConfirmedAppointment(token, slug);

        Authorize(Client, token);
        var resp = await Client.PatchAsJsonAsync($"/api/admin/appointments/{appointmentId}", new { status = "CANCELLED" });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
    }

    // ─── Manual (owner-created) appointment booking ────────────────────────

    private async Task<(string BusinessId, string ItemId, DateTime Date)> SeedBusinessWithServiceAndAvailability(string token, string slug)
    {
        Authorize(Client, token);
        var serviceResp = await Client.PostAsJsonAsync("/api/admin/items", new CreateItemRequest("Cut", "Cut", "Cut", 30, 20m));
        var service = await serviceResp.Content.ReadFromJsonAsync<ItemDto>();

        // Tomorrow, not today -- avoids the "isToday" cutoff in AvailabilityService rejecting
        // slots that fall before the current wall-clock time depending on when the test runs.
        var date = AppClock.Now.Date.AddDays(1);
        await Client.PostAsJsonAsync("/api/admin/schedule",
            new List<WorkingHoursDto> { new(null, (int)date.DayOfWeek, "09:00", "18:00", true) });

        using var db = Db();
        var business = db.Businesses.First(b => b.Slug == slug);
        return (business.Id, service!.Id, date);
    }

    [Fact]
    public async Task CreateAppointment_ExistingCustomer_Succeeds()
    {
        var slug = "admin-book-existing";
        var token = await RegisterAndLoginBusiness("admin-book-existing@example.com", slug);
        var (businessId, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);

        string customerId;
        using (var db = Db())
        {
            var customer = new Customer { BusinessId = businessId, Name = "Mohamed", Phone = "+15550001111" };
            db.Customers.Add(customer);
            db.SaveChanges();
            customerId = customer.Id;
        }

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            customerId, null, null, itemId, date.ToString("yyyy-MM-dd"), "09:00", null));

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        var dto = await resp.Content.ReadFromJsonAsync<DashboardAppointmentDto>();
        Assert.Equal("Mohamed", dto!.Customer.Name);
    }

    [Fact]
    public async Task CreateAppointment_NewCustomer_UpsertsByPhone()
    {
        var slug = "admin-book-new";
        var token = await RegisterAndLoginBusiness("admin-book-new@example.com", slug);
        var (businessId, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Sara", "+15559998888", itemId, date.ToString("yyyy-MM-dd"), "09:00", null));

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        using var db = Db();
        Assert.Single(db.Customers.Where(c => c.BusinessId == businessId && c.Phone == "+15559998888"));
    }

    // The owner types the number the local way; the customer who booked on the website or
    // WhatsApp is stored as E.164 -- same person, so no duplicate Customer row.
    [Fact]
    public async Task CreateAppointment_LocalFormatPhone_MatchesExistingE164Customer()
    {
        var slug = "admin-book-local-phone";
        var token = await RegisterAndLoginBusiness("admin-book-local-phone@example.com", slug);
        var (businessId, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);
        string customerId;
        using (var db = Db())
        {
            var customer = new Customer { BusinessId = businessId, Name = "Rami", Phone = "+972501112244" };
            db.Customers.Add(customer);
            db.SaveChanges();
            customerId = customer.Id;
        }

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Rami", "050-111-2244", itemId, date.ToString("yyyy-MM-dd"), "09:00", null));

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        using var verifyDb = Db();
        var only = Assert.Single(verifyDb.Customers.Where(c => c.BusinessId == businessId));
        Assert.Equal(customerId, only.Id);
    }

    // QA run 2: typing a different name with an existing customer's phone renamed that customer
    // everywhere, past appointments included.
    [Fact]
    public async Task CreateAppointment_ExistingPhoneDifferentName_RejectsWithoutRenaming()
    {
        var slug = "admin-book-phone-clash";
        var token = await RegisterAndLoginBusiness("admin-book-phone-clash@example.com", slug);
        var (businessId, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);
        using (var db = Db())
        {
            db.Customers.Add(new Customer { BusinessId = businessId, Name = "Rami", FamilyName = "Levi", Phone = "+972501112255" });
            db.SaveChanges();
        }

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Dana", "050-111-2255", itemId, date.ToString("yyyy-MM-dd"), "09:00", null));

        Assert.Equal(HttpStatusCode.Conflict, resp.StatusCode);
        Assert.Contains("Rami Levi", await resp.Content.ReadAsStringAsync());
        using var verifyDb = Db();
        var only = Assert.Single(verifyDb.Customers.Where(c => c.BusinessId == businessId));
        Assert.Equal("Rami", only.Name);
        Assert.Empty(verifyDb.Appointments.Where(a => a.BusinessId == businessId));
    }

    [Fact]
    public async Task CreateAppointment_ExistingPhoneSameName_FillsMissingFamilyName()
    {
        var slug = "admin-book-phone-same";
        var token = await RegisterAndLoginBusiness("admin-book-phone-same@example.com", slug);
        var (businessId, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);
        using (var db = Db())
        {
            db.Customers.Add(new Customer { BusinessId = businessId, Name = "Rami", Phone = "+972501112266" });
            db.SaveChanges();
        }

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "rami", "050-111-2266", itemId, date.ToString("yyyy-MM-dd"), "09:00", null, CustomerFamilyName: "Levi"));

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        using var verifyDb = Db();
        var only = Assert.Single(verifyDb.Customers.Where(c => c.BusinessId == businessId));
        Assert.Equal("Rami", only.Name);
        Assert.Equal("Levi", only.FamilyName);
    }

    // QA run 2: "Upcoming" listed the furthest booking first.
    [Fact]
    public async Task GetAppointments_Upcoming_SoonestFirst_Past_NewestFirst()
    {
        var slug = "admin-list-order";
        var token = await RegisterAndLoginBusiness("admin-list-order@example.com", slug);
        var (businessId, itemId, _) = await SeedBusinessWithServiceAndAvailability(token, slug);
        using (var db = Db())
        {
            var customer = new Customer { BusinessId = businessId, Name = "Order", Phone = "+972501119900" };
            db.Customers.Add(customer);
            foreach (var days in new[] { 14, 2, 7, -3, -10 })
                db.Appointments.Add(new Appointment
                {
                    BusinessId = businessId, CustomerId = customer.Id, ItemId = itemId,
                    Date = AppClock.Now.Date.AddDays(days), StartTime = "09:00", EndTime = "09:30",
                    Status = AppointmentStatus.CONFIRMED,
                });
            db.SaveChanges();
        }

        Authorize(Client, token);
        var upcoming = await Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/admin/appointments?filter=upcoming");
        var past = await Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/admin/appointments?filter=past");

        var upcomingDates = upcoming!.Select(a => a.GetProperty("date").GetString()).ToList();
        var pastDates = past!.Select(a => a.GetProperty("date").GetString()).ToList();
        Assert.Equal(upcomingDates.Order().ToList(), upcomingDates);
        Assert.Equal(3, upcomingDates.Count);
        Assert.Equal(pastDates.OrderDescending().ToList(), pastDates);
        Assert.Equal(2, pastDates.Count);
    }

    // QA run 11 OWN-67: "all"/"past" returned the whole history; the page's filters ran in the browser.
    [Fact]
    public async Task GetAppointments_IsCapped_AndFiltersOnTheServer()
    {
        var slug = "admin-list-page";
        var token = await RegisterAndLoginBusiness("admin-list-page@example.com", slug);
        var (businessId, itemId, _) = await SeedBusinessWithServiceAndAvailability(token, slug);
        using (var db = Db())
        {
            var dana = new Customer { BusinessId = businessId, Name = "Dana", FamilyName = "Cohen", Phone = "+972501112233" };
            var omer = new Customer { BusinessId = businessId, Name = "Omer", Phone = "+972509998877" };
            db.Customers.AddRange(dana, omer);
            for (var i = 1; i <= 120; i++)
                db.Appointments.Add(new Appointment
                {
                    BusinessId = businessId, CustomerId = omer.Id, ItemId = itemId,
                    Date = AppClock.Now.Date.AddDays(-i), StartTime = "09:00", EndTime = "09:30",
                    Status = AppointmentStatus.CONFIRMED,
                });
            // The oldest appointment, beyond the first page.
            db.Appointments.Add(new Appointment
            {
                BusinessId = businessId, CustomerId = dana.Id, ItemId = itemId,
                Date = AppClock.Now.Date.AddDays(-400), StartTime = "10:00", EndTime = "10:30",
                Status = AppointmentStatus.CANCELLED, RecurringSeriesId = null,
            });
            db.SaveChanges();
        }
        Authorize(Client, token);

        var first = await Client.GetAsync("/api/admin/appointments?filter=all");
        var firstPage = await first.Content.ReadFromJsonAsync<List<System.Text.Json.JsonElement>>();
        Assert.Equal(AdminController.AppointmentsPageSize, firstPage!.Count);
        Assert.Equal("121", first.Headers.GetValues("X-Total-Count").Single());

        var more = await Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/admin/appointments?filter=all&take=200");
        Assert.Equal(121, more!.Count);

        // The next page continues where the first stopped, with no overlap.
        var second = await Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            $"/api/admin/appointments?filter=all&skip={AdminController.AppointmentsPageSize}");
        Assert.Equal(21, second!.Count);
        var ids = firstPage.Concat(second).Select(a => a.GetProperty("id").GetString()).ToList();
        Assert.Equal(121, ids.Distinct().Count());
        Assert.Equal(more.Select(a => a.GetProperty("id").GetString()), ids);
        // A take above the cap is clamped, not refused.
        var capped = await Client.GetAsync($"/api/admin/appointments?filter=all&take={AdminController.AppointmentsMaxTake + 500}");
        Assert.Equal(HttpStatusCode.OK, capped.StatusCode);

        // Search by family name or phone reaches past the first page.
        var byName = await Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/admin/appointments?filter=all&search=cohen");
        Assert.Equal("Dana", Assert.Single(byName!).GetProperty("customer").GetProperty("name").GetString());
        var byPhone = await Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/admin/appointments?filter=all&search=1112233");
        Assert.Single(byPhone!);

        // Status is the one the list shows: past confirmed ones read COMPLETED.
        var completed = await Client.GetAsync("/api/admin/appointments?filter=past&status=COMPLETED&take=1");
        Assert.Equal("120", completed.Headers.GetValues("X-Total-Count").Single());
        var confirmed = await Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/admin/appointments?filter=past&status=CONFIRMED");
        Assert.Empty(confirmed!);
        var cancelled = await Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/admin/appointments?filter=all&status=CANCELLED");
        Assert.Single(cancelled!);

        var recurring = await Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>("/api/admin/appointments?filter=all&type=recurring");
        Assert.Empty(recurring!);

        var range = await Client.GetFromJsonAsync<List<System.Text.Json.JsonElement>>(
            $"/api/admin/appointments?filter=all&startDate={AppClock.Now.Date.AddDays(-5):yyyy-MM-dd}&endDate={AppClock.Now.Date.AddDays(-1):yyyy-MM-dd}");
        Assert.Equal(5, range!.Count);
    }

    [Fact]
    public async Task CreateAppointment_GarbagePhone_ReturnsBadRequest()
    {
        var slug = "admin-book-bad-phone";
        var token = await RegisterAndLoginBusiness("admin-book-bad-phone@example.com", slug);
        var (businessId, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Sara", "ASD", itemId, date.ToString("yyyy-MM-dd"), "09:00", null));

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        using var db = Db();
        Assert.False(db.Customers.Any(c => c.BusinessId == businessId));
    }

    [Fact]
    public async Task CreateAppointment_NewCustomer_StoresFirstAndFamilyNameSeparately()
    {
        var slug = "admin-book-split-name";
        var token = await RegisterAndLoginBusiness("admin-book-split-name@example.com", slug);
        var (businessId, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Sara", "+15559997777", itemId, date.ToString("yyyy-MM-dd"), "09:00", null, CustomerFamilyName: "Connor"));

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        using var db = Db();
        var customer = db.Customers.Single(c => c.BusinessId == businessId && c.Phone == "+15559997777");
        Assert.Equal("Sara", customer.Name);
        Assert.Equal("Connor", customer.FamilyName);
    }

    [Fact]
    public async Task CreateAppointment_BusinessHasWhatsAppLinked_SendsBookingConfirmation()
    {
        var slug = "admin-book-confirms";
        var token = await RegisterAndLoginBusiness("admin-book-confirms@example.com", slug);
        var (businessId, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);

        using (var db = Db())
        {
            var business = db.Businesses.First(b => b.Id == businessId);
            business.WhatsAppNumber = "+15559990000";
            db.SaveChanges();
        }

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Confirm Me", "+15551119999", itemId, date.ToString("yyyy-MM-dd"), "09:00", null));
        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);

        Assert.Contains(Factory.WhatsAppSender.Sent, s => s.BusinessId == businessId && s.Phone == "+15551119999");
    }

    [Fact]
    public async Task CreateAppointment_ForAlreadyRegisteredCustomer_ShowsUpInTheirOwnBookings()
    {
        var slug = "admin-book-linked";
        var token = await RegisterAndLoginBusiness("admin-book-linked@example.com", slug);
        var (_, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);

        // The customer already has a CustomerAccount (e.g. from a previous WhatsApp login with a
        // different business) before the owner ever types their phone number in here.
        var customer = await LoginCustomerViaWhatsAppAsync("+15559991234", "Riley", "Owner");

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Riley", "+15559991234", itemId, date.ToString("yyyy-MM-dd"), "09:00", null, CustomerFamilyName: "Owner"));
        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);

        Client.DefaultRequestHeaders.Authorization = null;
        Authorize(Client, customer.Token);
        var mine = await Client.GetFromJsonAsync<List<CustomerAppointmentDto>>("/api/customer/appointments?filter=upcoming");

        Assert.Single(mine!);
    }

    [Fact]
    public async Task CreateAppointment_ConflictingSlotWithoutForce_ReturnsConflict()
    {
        var slug = "admin-book-conflict";
        var token = await RegisterAndLoginBusiness("admin-book-conflict@example.com", slug);
        var (_, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);
        var dateStr = date.ToString("yyyy-MM-dd");

        Authorize(Client, token);
        await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(null, "A", "+15551110001", itemId, dateStr, "09:00", null));
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(null, "B", "+15551110002", itemId, dateStr, "09:00", null));

        Assert.Equal(HttpStatusCode.Conflict, resp.StatusCode);
    }

    [Fact]
    public async Task CreateAppointment_ForceTrue_OverridesUnavailableSlot()
    {
        var slug = "admin-book-force";
        var token = await RegisterAndLoginBusiness("admin-book-force@example.com", slug);
        var (_, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);

        Authorize(Client, token);
        // 19:00 falls outside the 09:00-18:00 working hours seeded above, so a normal
        // (non-forced) booking at this time would be rejected as unavailable.
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Walkin", "+15551234567", itemId, date.ToString("yyyy-MM-dd"), "19:00", null, Force: true));

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
    }

    // Forcing skips the availability engine, but must still refuse a time that's already passed
    // (it would count as completed at once and unlock a verified review), one ending past
    // midnight ("23:45" + 30 min used to be saved as "24:15"), and a malformed time.
    [Theory]
    [InlineData(-1, "10:00", "already passed")]
    [InlineData(1, "23:45", "midnight")]
    [InlineData(1, "25:00", "Invalid time")]
    [InlineData(1, "9:00", "Invalid time")]
    public async Task CreateAppointment_ForceTrue_RejectsImpossibleTimes(int daysFromToday, string startTime, string expectedError)
    {
        var slug = $"admin-force-bad-{daysFromToday + 1}-{startTime.Replace(":", "")}";
        var token = await RegisterAndLoginBusiness($"{slug}@example.com", slug);
        var (businessId, itemId, _) = await SeedBusinessWithServiceAndAvailability(token, slug);

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Walkin", "+15551234567", itemId, AppClock.Now.Date.AddDays(daysFromToday).ToString("yyyy-MM-dd"), startTime, null, Force: true));

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Contains(expectedError, await resp.Content.ReadAsStringAsync());
        using var db = Db();
        Assert.False(db.Appointments.Any(a => a.BusinessId == businessId));
    }

    [Fact]
    public async Task CreateAppointment_ForceTrue_EndingExactlyAtMidnight_IsAllowed()
    {
        var slug = "admin-force-midnight";
        var token = await RegisterAndLoginBusiness("admin-force-midnight@example.com", slug);
        var (_, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);

        Authorize(Client, token);
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Walkin", "+15551234567", itemId, date.ToString("yyyy-MM-dd"), "23:30", null, Force: true));

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
    }

    [Fact]
    public async Task CreateAppointment_ForceTrue_StillRejectsExactOverlap()
    {
        var slug = "admin-book-force-overlap";
        var token = await RegisterAndLoginBusiness("admin-book-force-overlap@example.com", slug);
        var (_, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);
        var dateStr = date.ToString("yyyy-MM-dd");

        Authorize(Client, token);
        await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(null, "A", "+15551110003", itemId, dateStr, "09:00", null));
        var resp = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "B", "+15551110004", itemId, dateStr, "09:00", null, Force: true));

        Assert.Equal(HttpStatusCode.Conflict, resp.StatusCode);
    }

    [Fact]
    public async Task CreateAppointment_DoesNotEnforcePerCustomerBookingLimits()
    {
        var slug = "admin-book-limits";
        var token = await RegisterAndLoginBusiness("admin-book-limits@example.com", slug);
        var (_, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);
        var dateStr = date.ToString("yyyy-MM-dd");

        Authorize(Client, token);
        await Client.PatchAsJsonAsync("/api/admin/settings", new { maxBookingsPerDay = 1 });

        const string phone = "+15557778888";
        var first = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(null, "Same Customer", phone, itemId, dateStr, "09:00", null));
        var second = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(null, "Same Customer", phone, itemId, dateStr, "10:00", null));

        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        Assert.Equal(HttpStatusCode.Created, second.StatusCode);
    }

    // ─── Owner-side reschedule ──────────────────────────────────────────────

    [Fact]
    public async Task Reschedule_ToAnAvailableSlot_MovesItAndFreesTheOldSlot()
    {
        var slug = "admin-reschedule-ok";
        var token = await RegisterAndLoginBusiness("admin-reschedule-ok@example.com", slug);
        var (businessId, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);
        var dateStr = date.ToString("yyyy-MM-dd");

        Authorize(Client, token);
        var created = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Riley", "+15551115001", itemId, dateStr, "09:00", null));
        var appt = await created.Content.ReadFromJsonAsync<DashboardAppointmentDto>();
        // Both reminders already went out for the old time.
        using (var db = Db())
        {
            var stored = db.Appointments.First(a => a.Id == appt!.Id);
            stored.ReminderSent = true;
            stored.ReminderSentSoon = true;
            db.SaveChanges();
        }

        var resp = await Client.PatchAsJsonAsync($"/api/admin/appointments/{appt!.Id}/reschedule",
            new RescheduleRequest(dateStr, "10:00"));
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);

        using (var db = Db())
        {
            var stored = db.Appointments.First(a => a.Id == appt.Id);
            Assert.Equal("10:00", stored.StartTime);
            // QA: the "3 hours before" flag wasn't reset, so the moved booking never got one.
            Assert.False(stored.ReminderSent);
            Assert.False(stored.ReminderSentSoon);
        }

        // The old 09:00 slot is free again.
        var rebooked = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Someone Else", "+15551115002", itemId, dateStr, "09:00", null));
        Assert.Equal(HttpStatusCode.Created, rebooked.StatusCode);
    }

    // QA run 2: a booking blocked its own neighbouring slots, so a 60-min 10:00 appointment
    // could never move to 10:30 -- not offered in the slot list, and rejected on save.
    [Fact]
    public async Task Reschedule_ByLessThanItsOwnLength_IsOfferedAndSaves()
    {
        var slug = "admin-reschedule-shift";
        var token = await RegisterAndLoginBusiness("admin-reschedule-shift@example.com", slug);
        var (_, _, date) = await SeedBusinessWithServiceAndAvailability(token, slug);
        var dateStr = date.ToString("yyyy-MM-dd");
        Authorize(Client, token);
        var hourItem = await (await Client.PostAsJsonAsync("/api/admin/items", new CreateItemRequest("Hour", "Hour", "Hour", 60, 50m)))
            .Content.ReadFromJsonAsync<ItemDto>();
        var created = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Shifter", "+15551115101", hourItem!.Id, dateStr, "10:00", null));
        var appt = (await created.Content.ReadFromJsonAsync<DashboardAppointmentDto>())!;

        async Task<List<string?>> Starts(string url) =>
            (await Client.GetFromJsonAsync<System.Text.Json.JsonElement>(url)).GetProperty("slots").EnumerateArray()
                .Select(x => x.GetProperty("start").GetString()).ToList();

        // Other bookers still can't take 10:30; the appointment being moved can.
        Assert.DoesNotContain("10:30", await Starts($"/api/admin/appointments/availability?date={dateStr}&itemId={hourItem.Id}"));
        Assert.Contains("10:30", await Starts($"/api/admin/appointments/availability?date={dateStr}&itemId={hourItem.Id}&excludeAppointmentId={appt.Id}"));

        using (var db = Db())
            await db.Appointments.Where(a => a.Id == appt.Id).ExecuteUpdateAsync(u => u.SetProperty(a => a.AttendanceStatus, "CONFIRMED"));
        var resp = await Client.PatchAsJsonAsync($"/api/admin/appointments/{appt.Id}/reschedule", new RescheduleRequest(dateStr, "10:30"));
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        // "I'm coming" was about the old time.
        using (var db = Db()) Assert.Null(db.Appointments.Single(a => a.Id == appt.Id).AttendanceStatus);

        // The customer's magic link: shift it back by 30 minutes. The public slot list only
        // excludes the appointment with its own token.
        Client.DefaultRequestHeaders.Authorization = null;
        string cancelToken;
        using (var db = Db()) cancelToken = db.Appointments.First(a => a.Id == appt.Id).CancelToken;
        var publicUrl = $"/api/{slug}/availability?date={dateStr}&itemId={hourItem.Id}&excludeAppointmentId={appt.Id}";
        Assert.DoesNotContain("10:00", await Starts(publicUrl + "&token=wrong"));
        Assert.Contains("10:00", await Starts(publicUrl + $"&token={cancelToken}"));
        var viaLink = await Client.PatchAsJsonAsync($"/api/{slug}/appointments/{appt.Id}?token={cancelToken}", new RescheduleRequest(dateStr, "10:00"));
        Assert.Equal(HttpStatusCode.OK, viaLink.StatusCode);
        using var verify = Db();
        Assert.Equal("10:00", verify.Appointments.First(a => a.Id == appt.Id).StartTime);

        // QA run 4 OWN-4: its own current slot is offered, and picking it was a 409.
        var sameViaLink = await Client.PatchAsJsonAsync($"/api/{slug}/appointments/{appt.Id}?token={cancelToken}", new RescheduleRequest(dateStr, "10:00"));
        Authorize(Client, token);
        var sameByOwner = await Client.PatchAsJsonAsync($"/api/admin/appointments/{appt.Id}/reschedule", new RescheduleRequest(dateStr, "10:00"));
        Assert.Equal(HttpStatusCode.OK, sameViaLink.StatusCode);
        Assert.Equal(HttpStatusCode.OK, sameByOwner.StatusCode);
    }

    [Fact]
    public async Task Reschedule_ToAnUnavailableSlot_ReturnsConflict()
    {
        var slug = "admin-reschedule-conflict";
        var token = await RegisterAndLoginBusiness("admin-reschedule-conflict@example.com", slug);
        var (_, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);
        var dateStr = date.ToString("yyyy-MM-dd");

        Authorize(Client, token);
        var created = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Riley", "+15551115003", itemId, dateStr, "09:00", null));
        var appt = await created.Content.ReadFromJsonAsync<DashboardAppointmentDto>();

        // 19:00 is outside the seeded 09:00-18:00 working hours.
        var resp = await Client.PatchAsJsonAsync($"/api/admin/appointments/{appt!.Id}/reschedule",
            new RescheduleRequest(dateStr, "19:00"));

        Assert.Equal(HttpStatusCode.Conflict, resp.StatusCode);
    }

    [Fact]
    public async Task Reschedule_WhilePendingCancellationApproval_ReturnsConflict()
    {
        var slug = "admin-reschedule-pending";
        var token = await RegisterAndLoginBusiness("admin-reschedule-pending@example.com", slug);
        var (businessId, itemId, date) = await SeedBusinessWithServiceAndAvailability(token, slug);
        var dateStr = date.ToString("yyyy-MM-dd");

        Authorize(Client, token);
        var created = await Client.PostAsJsonAsync("/api/admin/appointments", new CreateAdminAppointmentRequest(
            null, "Riley", "+15551115004", itemId, dateStr, "09:00", null));
        var appt = await created.Content.ReadFromJsonAsync<DashboardAppointmentDto>();

        using (var db = Db())
        {
            var stored = db.Appointments.First(a => a.Id == appt!.Id);
            stored.PendingCancellationApproval = true;
            db.SaveChanges();
        }

        var resp = await Client.PatchAsJsonAsync($"/api/admin/appointments/{appt!.Id}/reschedule",
            new RescheduleRequest(dateStr, "10:00"));

        Assert.Equal(HttpStatusCode.Conflict, resp.StatusCode);
    }

    // ─── Customer search (used by CustomerPicker when booking) ─────────────

    [Fact]
    public async Task SearchCustomers_FullNameQuery_MatchesAcrossNameAndFamilyName()
    {
        var slug = "admin-search-fullname";
        var token = await RegisterAndLoginBusiness("admin-search-fullname@example.com", slug);
        var (businessId, _, _) = await SeedBusinessWithServiceAndAvailability(token, slug);

        using (var db = Db())
        {
            db.Customers.Add(new Customer { BusinessId = businessId, Name = "John", FamilyName = "Smith", Phone = "+15559990000" });
            db.SaveChanges();
        }

        Authorize(Client, token);
        var results = await Client.GetFromJsonAsync<List<CustomerSummary>>("/api/admin/customers/search?query=John%20Smith");

        Assert.Contains(results!, c => c.Phone == "+15559990000");
    }
}
