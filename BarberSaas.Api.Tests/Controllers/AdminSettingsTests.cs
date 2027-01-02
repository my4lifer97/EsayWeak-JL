using System.Net.Http.Json;
using BarberSaas.Api.DTOs;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// PATCH /api/admin/settings must treat a key genuinely absent from the request body as "leave
// this field alone", not "reset it to its default" -- the current SettingsPage always submits
// every field, so this was never reachable from that client, but any narrower caller (a future
// mobile app, a script) hitting this endpoint with a true partial payload would otherwise wipe
// every other field.
public class AdminSettingsTests : IntegrationTestBase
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

    [Fact]
    public async Task PartialUpdate_OmittedFields_AreLeftUntouched()
    {
        var token = await RegisterAndLoginBusiness("settings-partial@example.com", "settings-partial-shop");
        Authorize(Client, token);

        var full = await Client.PatchAsJsonAsync("/api/admin/settings", new
        {
            city = "Tel Aviv", addressLine = "1 Rothschild", waitlistEnabled = false,
        });
        Assert.Equal(System.Net.HttpStatusCode.OK, full.StatusCode);

        // A true partial payload -- only this one key present in the JSON body.
        var partial = await Client.PatchAsJsonAsync("/api/admin/settings", new { waitlistEnabled = true });
        Assert.Equal(System.Net.HttpStatusCode.OK, partial.StatusCode);

        var settings = await Client.GetFromJsonAsync<SettingsDto>("/api/admin/settings");
        Assert.True(settings!.WaitlistEnabled);
        Assert.Equal("Tel Aviv", settings.City);
        Assert.Equal("1 Rothschild", settings.AddressLine);
    }

    [Fact]
    public async Task ExplicitNull_StillClearsAField()
    {
        var token = await RegisterAndLoginBusiness("settings-explicit-null@example.com", "settings-explicit-null-shop");
        Authorize(Client, token);

        await Client.PatchAsJsonAsync("/api/admin/settings", new { city = "Haifa" });

        // The real SettingsPage sends an explicit null (not an omitted key) when a field is
        // cleared -- that must still work exactly as before.
        var clear = await Client.PatchAsJsonAsync("/api/admin/settings", new { city = (string?)null });
        Assert.Equal(System.Net.HttpStatusCode.OK, clear.StatusCode);

        var settings = await Client.GetFromJsonAsync<SettingsDto>("/api/admin/settings");
        Assert.Null(settings!.City);
    }

    // QA run 2: negative limits, unknown languages and unreachable notify contacts were accepted.
    [Theory]
    [InlineData("{\"maxBookingsPerDay\": -1}")]
    [InlineData("{\"maxBookingsPerWeek\": 0}")]
    [InlineData("{\"language\": \"FR\"}")]
    [InlineData("{\"language\": \"5\"}")]
    [InlineData("{\"inquiryWhatsAppNumber\": \"call me\"}")]
    [InlineData("{\"cancelApprovalWhatsAppNumber\": \"12\"}")]
    [InlineData("{\"inquiryEmail\": \"not-an-email\"}")]
    [InlineData("{\"cancelApprovalEmail\": \"a@b\"}")]
    public async Task InvalidSettings_Are400_AndChangeNothing(string json)
    {
        var token = await RegisterAndLoginBusiness($"settings-invalid-{Guid.NewGuid():N}@example.com", $"settings-invalid-{Guid.NewGuid():N}"[..30]);
        Authorize(Client, token);
        var before = await Client.GetStringAsync("/api/admin/settings");

        var resp = await Client.PatchAsync("/api/admin/settings", new StringContent(json, System.Text.Encoding.UTF8, "application/json"));

        Assert.Equal(System.Net.HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Equal(before, await Client.GetStringAsync("/api/admin/settings"));
    }

    // Prod 2026-10-23: a cancel-approval number saved before validation existed blocked every save,
    // and the form hides that field while approval is off, so the owner couldn't fix it.
    [Fact]
    public async Task StoredInvalidContact_SentBackUnchanged_DoesNotBlockSave()
    {
        var token = await RegisterAndLoginBusiness("settings-legacy@example.com", "settings-legacy-shop");
        Authorize(Client, token);
        using (var db = Db())
        {
            var b = db.Businesses.Single(x => x.Slug == "settings-legacy-shop");
            b.CancelApprovalWhatsAppNumber = "12";
            b.InquiryEmail = "a@b";
            b.Phone = "call me";
            db.SaveChanges();
        }

        var save = await Client.PatchAsJsonAsync("/api/admin/settings", new
        {
            city = "Haifa", cancelApprovalWhatsAppNumber = "12", inquiryEmail = "a@b", phone = "call me",
        });
        Assert.Equal(System.Net.HttpStatusCode.OK, save.StatusCode);
        Assert.Equal("Haifa", (await Client.GetFromJsonAsync<SettingsDto>("/api/admin/settings"))!.City);

        // Changing it to another invalid value is still refused.
        var changed = await Client.PatchAsJsonAsync("/api/admin/settings", new { cancelApprovalWhatsAppNumber = "13" });
        Assert.Equal(System.Net.HttpStatusCode.BadRequest, changed.StatusCode);
    }

    // The WhatsApp chatbot's settings left the page on 2027-01-02: what an owner had saved stays in
    // the database, and an older copy of the app that still sends them changes nothing.
    [Fact]
    public async Task TheOldChatbotSettings_AreLeftAsTheyWere()
    {
        var token = await RegisterAndLoginBusiness("settings-messages@example.com", "settings-messages-shop");
        Authorize(Client, token);
        using (var db = Db())
        {
            db.Businesses.Single(x => x.Slug == "settings-messages-shop").ChatbotWelcomeMessageEn = "Welcome!";
            db.SaveChanges();
        }

        var ok = await Client.PatchAsJsonAsync("/api/admin/settings", new { chatbotWelcomeMessageEn = "other", chatbotEnabled = false, chatbotInquiryEnabled = true });

        Assert.Equal(System.Net.HttpStatusCode.OK, ok.StatusCode);
        Assert.DoesNotContain("chatbotWelcome", await Client.GetStringAsync("/api/admin/settings"));
        using var after = Db();
        var saved = after.Businesses.Single(x => x.Slug == "settings-messages-shop");
        Assert.Equal(("Welcome!", true, true), (saved.ChatbotWelcomeMessageEn, saved.ChatbotEnabled, saved.ChatbotInquiryEnabled));
    }
}
