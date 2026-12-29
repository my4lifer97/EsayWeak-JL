using System.Net.Http.Headers;
using System.Net.Http.Json;
using BarberSaas.Api.Data;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.Extensions.DependencyInjection;

namespace BarberSaas.Api.Tests;

// Each test class gets its own factory (and therefore its own isolated InMemory database),
// since xUnit creates a fresh instance of the test class per [Fact].
public abstract class IntegrationTestBase : IDisposable
{
    protected readonly TestWebApplicationFactory Factory;
    protected readonly HttpClient Client;

    // A throwaway business+service, seeded lazily on first use, that LoginCustomerViaWhatsAppAsync
    // issues its booking-link tokens against. Its identity never leaks into the returned customer
    // JWT (CustomerJwtService.Generate only encodes the CustomerAccount, not the business/service the
    // login token happened to be minted for), so every test in a class can safely share the same
    // one instead of each call seeding its own business.
    private string? _loginBusinessId;
    private string? _loginItemId;

    protected IntegrationTestBase() : this(configureCardcom: false) { }

    protected IntegrationTestBase(bool configureCardcom, bool configureOpenAi = false, bool inlineNotifications = true)
    {
        Factory = new TestWebApplicationFactory(configureCardcom, configureOpenAi, inlineNotifications);
        Client = Factory.CreateClient();
    }

    protected AppDbContext Db() => Factory.CreateDbContext();

    protected static void Authorize(HttpClient client, string token) =>
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

    // Replaces the old phone+OTP two-step (request code, verify code) test helper: mints a
    // WhatsAppBookingToken directly (bypassing the WhatsApp webhook itself, which needs a real
    // Twilio signature -- see WhatsAppControllerTests for webhook-level coverage) and redeems it
    // through the real POST /api/customer/auth/whatsapp endpoint, exactly like WhatsAppLandingPage
    // does. `name`/`familyName` are combined into a single WhatsApp "profile name" so the
    // endpoint's name-splitting reproduces them exactly, keeping every existing call site
    // (phone, name, familyName) unchanged.
    protected async Task<WhatsAppLoginResult> LoginCustomerViaWhatsAppAsync(string phone, string name = "First", string familyName = "Last")
    {
        await EnsureLoginBusinessSeededAsync();

        using var scope = Factory.Services.CreateScope();
        var tokens = scope.ServiceProvider.GetRequiredService<WhatsAppBookingTokenService>();
        var profileName = string.IsNullOrWhiteSpace(familyName) ? name : $"{name} {familyName}";
        var tokenRow = await tokens.CreateAsync(_loginBusinessId!, _loginItemId!, phone, profileName);

        var resp = await Client.PostAsJsonAsync("/api/customer/auth/whatsapp", new { token = tokenRow.Id });
        resp.EnsureSuccessStatusCode();
        return (await resp.Content.ReadFromJsonAsync<WhatsAppLoginResult>())!;
    }

    // Public booking requires a customer session, and the booked phone is the session's -- so this
    // logs in as req.CustomerPhone (once per phone, per test) and books with that token. The token
    // goes on the request itself, so a business token left on Client's default headers is untouched.
    private readonly Dictionary<string, string> _customerTokens = new();

    protected async Task<HttpResponseMessage> BookAsCustomerAsync(string slug, BookAppointmentRequest req)
    {
        if (!_customerTokens.TryGetValue(req.CustomerPhone, out var token))
        {
            token = (await LoginCustomerViaWhatsAppAsync(req.CustomerPhone, req.CustomerName, req.CustomerFamilyName ?? "")).Token;
            _customerTokens[req.CustomerPhone] = token;
        }
        var msg = new HttpRequestMessage(HttpMethod.Post, $"/api/{slug}/appointments") { Content = JsonContent.Create(req) };
        msg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await Client.SendAsync(msg);
    }

    private async Task EnsureLoginBusinessSeededAsync()
    {
        if (_loginBusinessId is not null) return;

        using var db = Db();
        var business = new Business { Name = "Login Seed Business", Email = $"{Guid.NewGuid():N}@login-seed.test", Slug = $"login-seed-{Guid.NewGuid():N}" };
        db.Businesses.Add(business);
        var item = new Item { BusinessId = business.Id, NameEn = "Seed Service", NameAr = "Seed Service", NameHe = "Seed Service", DurationMinutes = 30, Price = 0 };
        db.Items.Add(item);
        await db.SaveChangesAsync();

        _loginBusinessId = business.Id;
        _loginItemId = item.Id;
    }

    public void Dispose()
    {
        Client.Dispose();
        Factory.Dispose();
        GC.SuppressFinalize(this);
    }

    // Puts an alert phone or email of the signed-in owner in the state of a typed code, without
    // sending one (ContactCodeTests covers the real way).
    protected async Task ConfirmContact(string? phone = null, string? email = null)
    {
        var me = (await Client.GetFromJsonAsync<SettingsDto>("/api/admin/settings"))!.Id;
        using var db = Db();
        db.BusinessEmailOtps.Add(new() { Email = $"contact:{me}:{OwnerContactService.Clean(phone ?? email, email is not null)}", Consumed = true });
        await db.SaveChangesAsync();
    }
}

public record WhatsAppLoginResult(string Token, string CustomerId, string Name, string FamilyName, string Phone, string BusinessSlug, string ItemId);
