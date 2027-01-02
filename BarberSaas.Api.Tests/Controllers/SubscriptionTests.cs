using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// The monthly payment over its whole life, against FakeCardcomService.
public class SubscriptionTests() : IntegrationTestBase(configureCardcom: true)
{
    private record DevCodeBody(string? DevCode);
    private const string Email = "owner@example.com";

    private async Task<string> Owner(Action<Business>? set = null)
    {
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Shop", Email, "password123", "pay-shop", AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<DevCodeBody>())!.DevCode!;
        var verify = await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(Email, code));
        var token = (await verify.Content.ReadFromJsonAsync<LoginResponse>())!.Token;
        using var db = Factory.CreateDbContext();
        set?.Invoke(await db.Businesses.SingleAsync());
        await db.SaveChangesAsync();
        Authorize(Client, token);
        return token;
    }

    private static Action<Business> Paying(double dueDaysAgo) => b =>
    {
        b.SubscriptionStatus = SubStatus.ACTIVE;
        b.CardcomToken = "tok|0530";
        b.CardcomNextChargeAt = DateTime.UtcNow.AddDays(-dueDaysAgo);
    };

    private Business Load()
    {
        using var db = Factory.CreateDbContext();
        return db.Businesses.AsNoTracking().Single();
    }

    private async Task Edit(Action<Business> set)
    {
        using var db = Factory.CreateDbContext();
        set(await db.Businesses.SingleAsync());
        await db.SaveChangesAsync();
    }

    private async Task<Dictionary<string, int>> Run()
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/cron/charge-subscriptions");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", TestWebApplicationFactory.CronSecret);
        var resp = await Client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        return (await resp.Content.ReadFromJsonAsync<Dictionary<string, int>>())!;
    }

    private async Task<JsonElement> Billing() =>
        (await Client.GetFromJsonAsync<JsonElement>("/api/admin/settings")).GetProperty("billing");

    private async Task Pay(string lowProfileId)
    {
        Factory.Cardcom.Results[lowProfileId] = new CardcomLowProfileResult(0, null, lowProfileId, "1", "tok|0530", 120m, Load().Id);
        await Client.PostAsync($"/api/billing/webhook?LowProfileId={lowProfileId}", null);
    }

    [Fact]
    public async Task Charge_MovesToNextMonth_AndCarriesWhatTheReceiptNeeds()
    {
        await Owner(Paying(0.5));
        var due = Load().CardcomNextChargeAt!.Value;

        Assert.Equal(1, (await Run())["charged"]);

        Assert.Equal(due.AddMonths(1), Load().CardcomNextChargeAt!.Value, TimeSpan.FromSeconds(1));
        var charge = Assert.Single(Factory.Cardcom.Charges);
        Assert.Equal((120m, "Shop", Email), (charge.Amount, charge.PayerName, charge.PayerEmail));
        Assert.Equal(0, (await Run())["total"]);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task FailedCharge_KeepsWorkingThroughGrace_ThenStops(bool throws)
    {
        await Owner(Paying(0.5));
        Factory.Cardcom.NextChargeSucceeds = false;
        Factory.Cardcom.NextChargeThrows = throws;

        Assert.Equal(1, (await Run())["failed"]);
        Assert.Equal(SubStatus.ACTIVE, Load().SubscriptionStatus);
        Assert.Single(Factory.OwnerEmail.Sent, m => m.Email == Email);

        await Edit(Paying(6.5));
        await Run();
        Assert.Equal(SubStatus.ACTIVE, Load().SubscriptionStatus);
        Assert.True((await Billing()).GetProperty("paymentFailed").GetBoolean());

        await Edit(Paying(7.5));
        Assert.Equal(1, (await Run())["ended"]);
        Assert.Equal(SubStatus.EXPIRED, Load().SubscriptionStatus);
        Assert.Equal(2, Factory.OwnerEmail.Sent.Count(m => m.Email == Email));
    }

    [Fact]
    public async Task RetriesOfOneMonth_ShareOneId()
    {
        await Owner(Paying(0.5));
        Factory.Cardcom.NextChargeSucceeds = false;
        await Run();
        Factory.Cardcom.NextChargeSucceeds = true;
        await Run();
        Assert.Equal(2, Factory.Cardcom.Charges.Count);
        Assert.Single(Factory.Cardcom.Charges.Select(c => c.UniqueId).Distinct());
    }

    [Fact]
    public async Task DisabledBusiness_IsNotCharged_AndNeverOwesTheMissedMonths()
    {
        await Owner(b => { Paying(100)(b); b.IsDisabled = true; });
        Assert.Equal(0, (await Run())["total"]);

        await Edit(b => b.IsDisabled = false);
        await Run();
        Assert.Equal(0, (await Run())["total"]);
        Assert.Single(Factory.Cardcom.Charges);
    }

    [Fact]
    public async Task Cancel_KeepsThePaidMonth_ThenEnds_WithoutCharging()
    {
        await Owner(Paying(-10));

        Assert.Equal(HttpStatusCode.OK, (await Client.PostAsync("/api/billing/cancel", null)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Client.PostAsync("/api/billing/cancel", null)).StatusCode);
        await Run();
        Assert.Equal(SubStatus.ACTIVE, Load().SubscriptionStatus);
        var billing = await Billing();
        Assert.Equal(JsonValueKind.Null, billing.GetProperty("nextChargeAt").ValueKind);
        Assert.Equal(JsonValueKind.String, billing.GetProperty("endsAt").ValueKind);

        await Edit(b => b.CardcomNextChargeAt = DateTime.UtcNow.AddHours(-1));
        await Run();
        Assert.Equal(SubStatus.EXPIRED, Load().SubscriptionStatus);
        Assert.Empty(Factory.Cardcom.Charges);
    }

    [Fact]
    public async Task SubscribingAgainAfterCancel_KeepsTheDaysAlreadyPaid()
    {
        await Owner(Paying(-10));
        var paidUntil = Load().CardcomNextChargeAt!.Value;
        await Client.PostAsync("/api/billing/cancel", null);

        Assert.Equal(HttpStatusCode.OK, (await Client.PostAsync("/api/billing/checkout-session", null)).StatusCode);
        await Pay("again");

        Assert.Equal(paidUntil.AddMonths(1), Load().CardcomNextChargeAt!.Value, TimeSpan.FromSeconds(1));
    }

    [Fact]
    public async Task PayingByCard_StartsAfterDaysPaidToTheAdmin()
    {
        var until = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(20);
        await Owner(b => { b.SubscriptionStatus = SubStatus.ACTIVE; b.PaidUntil = until; });
        await Pay("first");
        Assert.Null(Load().PaidUntil);
        Assert.Equal(until.AddDays(1).ToDateTime(TimeOnly.MinValue).AddMonths(1), Load().CardcomNextChargeAt);
    }

    [Fact]
    public async Task Checkout_RefusedWhileAlreadyPaying()
    {
        await Owner(Paying(-10));
        Assert.Equal(HttpStatusCode.Conflict, (await Client.PostAsync("/api/billing/checkout-session", null)).StatusCode);
        Assert.Empty(Factory.Cardcom.CreateCalls);
    }
}

public class BillingTermsTests
{
    private static BillingTerms Terms(string? startsOn, string terminal = "1000") => new(new ConfigurationBuilder()
        .AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Cardcom:TerminalNumber"] = terminal, ["Cardcom:ApiName"] = "x", ["Billing:StartsOn"] = startsOn,
        }).Build());

    private static readonly DateTime Now = new(2027, 3, 10, 12, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData(null, "1000", false, false)]
    [InlineData("", "1000", false, false)]
    [InlineData("10/03/2027", "1000", false, false)]
    [InlineData("2027-03-01", "", false, false)]
    [InlineData("2027-03-11", "1000", false, false)]
    [InlineData("2027-03-01", "1000", true, false)] // open, but everyone still has their 30 days
    [InlineData("2027-02-01", "1000", true, true)]
    public void OpensOnlyWithBoth_AndEndsNoTrialForThirtyDays(string? startsOn, string terminal, bool on, bool enforced)
    {
        var terms = Terms(startsOn, terminal);
        Assert.Equal(on, terms.On(Now));
        Assert.Equal(enforced, terms.TrialsEnforced(Now));
    }

    [Fact]
    public void OldTrial_IsShownAsThirtyDaysFromOpening()
    {
        var opened = DateTime.UtcNow.Date.AddDays(-5);
        var old = new Business { Name = "a", Email = "a", Slug = "a", PasswordHash = "x", TrialEndsAt = opened.AddDays(-60) };
        Assert.Equal(opened.AddDays(30), Terms(opened.ToString("yyyy-MM-dd")).TrialEndsAt(old));
        Assert.Equal(old.TrialEndsAt, Terms(null).TrialEndsAt(old));
    }
}

// What is sent to Cardcom and how its nested answer is read.
public class CardcomServiceTests
{
    private class Handler(string answer) : HttpMessageHandler
    {
        public string Sent = "";
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Sent = await request.Content!.ReadAsStringAsync(ct);
            return new(HttpStatusCode.OK) { Content = new StringContent(answer, System.Text.Encoding.UTF8, "application/json") };
        }
    }

    private static (CardcomService, Handler) Make(string answer, string? document = "Receipt")
    {
        var handler = new Handler(answer);
        return (new(new HttpClient(handler), new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Cardcom:TerminalNumber"] = "1000", ["Cardcom:ApiName"] = "x", ["Cardcom:DocumentType"] = document,
        }).Build()), handler);
    }

    [Fact]
    public async Task Result_TakesTokenAndExpiryFromTokenInfo()
    {
        var (service, _) = Make("""{"ResponseCode":0,"TranzactionId":77,"ReturnValue":"biz","TokenInfo":{"Token":"t-1","CardMonth":5,"CardYear":2030},"TranzactionInfo":{"Amount":120.0}}""");
        var r = await service.GetLowProfileResultAsync("lp");
        Assert.Equal(("t-1|0530", "77", "biz", 120m), (r.CardToken, r.TranzactionId, r.ReturnValue, r.Amount));
    }

    [Theory]
    [InlineData("Receipt", true)]
    [InlineData("", false)]
    public async Task Charge_SendsCardExpiryIdAndReceipt(string document, bool receipt)
    {
        var (service, handler) = Make("""{"ResponseCode":0,"TranzactionId":78}""", document);
        await service.ChargeByTokenAsync(new("t-1|0530", 120, "Torlink", "Shop", "a@b.c", "biz-20270101"));
        var sent = JsonDocument.Parse(handler.Sent).RootElement;
        Assert.Equal("t-1", sent.GetProperty("Token").GetString());
        Assert.Equal("0530", sent.GetProperty("CardExpirationMMYY").GetString());
        Assert.Equal("biz-20270101", sent.GetProperty("ExternalUniqTranId").GetString());
        Assert.Equal(receipt, sent.GetProperty("Document").ValueKind == JsonValueKind.Object);
    }
}
