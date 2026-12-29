using System.Net;
using System.Net.Http.Json;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// Alerts may go only to a phone or email whose owner typed the code sent to it (OwnerContactService).
public class ContactCodeTests : IntegrationTestBase
{
    private const string Phone = "+972501110001";
    private record RegisterResponse(string? DevCode);
    private record CodeResponse(string? DevCode, string? Channel);
    private record ErrorResponse(string Error);

    private async Task SignUp(string slug)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Business", email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var verify = await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code));
        Authorize(Client, (await verify.Content.ReadFromJsonAsync<LoginResponse>())!.Token);
    }

    private Task<HttpResponseMessage> Save(object settings) => Client.PatchAsJsonAsync("/api/admin/settings", settings);
    private async Task<SettingsDto> Settings() => (await Client.GetFromJsonAsync<SettingsDto>("/api/admin/settings"))!;
    private async Task Refused(object settings, string error)
    {
        var resp = await Save(settings);
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Equal(error, (await resp.Content.ReadFromJsonAsync<ErrorResponse>())!.Error);
    }

    [Theory]
    [InlineData("inquiryWhatsAppNumber", "050-111-0001", Phone)]
    [InlineData("cancelApprovalWhatsAppNumber", "050-111-0001", Phone)]
    [InlineData("inquiryEmail", "Me@Example.com", "me@example.com")]
    [InlineData("cancelApprovalEmail", "Me@Example.com", "me@example.com")]
    public async Task ANewContact_IsSavedOnlyAfterItsCode(string field, string typed, string stored)
    {
        await SignUp($"contact-{field.ToLowerInvariant()}");
        var isEmail = field.EndsWith("Email");
        var change = new Dictionary<string, object?> { [field] = typed };
        await Refused(change, isEmail ? OwnerContactService.UnconfirmedEmail : OwnerContactService.UnconfirmedPhone);

        var body = isEmail ? new { phone = (string?)null, email = (string?)typed } : new { phone = (string?)typed, email = (string?)null };
        var sent = (await (await Client.PostAsJsonAsync("/api/admin/contact-codes", body)).Content.ReadFromJsonAsync<CodeResponse>())!;
        Assert.Equal(isEmail ? "email" : "whatsapp", sent.Channel);
        if (isEmail) Assert.Contains(Factory.Email.Sent, m => m.Email == stored && m.Body.Contains(sent.DevCode!));

        var wrong = sent.DevCode == "111111" ? "222222" : "111111";
        Assert.Equal(HttpStatusCode.BadRequest, (await Client.PostAsJsonAsync("/api/admin/contact-codes/verify", new { body.phone, body.email, code = wrong })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(change)).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await Client.PostAsJsonAsync("/api/admin/contact-codes/verify", new { body.phone, body.email, code = sent.DevCode })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Save(change)).StatusCode);
        var s = await Settings();
        Assert.Equal(stored, field switch { "inquiryWhatsAppNumber" => s.InquiryWhatsAppNumber, "cancelApprovalWhatsAppNumber" => s.CancelApprovalWhatsAppNumber, "inquiryEmail" => s.InquiryEmail?.ToLowerInvariant(), _ => s.CancelApprovalEmail?.ToLowerInvariant() });
        // The other alert may use the same contact without a second code, and saving again asks nothing.
        var other = field.StartsWith("inquiry") ? field.Replace("inquiry", "cancelApproval") : field.Replace("cancelApproval", "inquiry");
        Assert.Equal(HttpStatusCode.OK, (await Save(new Dictionary<string, object?> { [field] = typed, [other] = typed })).StatusCode);
    }

    [Fact]
    public async Task AnotherOwnersCode_DoesNotCount_AndFiveWrongTriesEndACode()
    {
        await SignUp("contact-first");
        await ConfirmContact(phone: Phone);
        await SignUp("contact-second");
        await Refused(new { inquiryWhatsAppNumber = Phone }, OwnerContactService.UnconfirmedPhone);

        var sent = (await (await Client.PostAsJsonAsync("/api/admin/contact-codes", new { phone = Phone })).Content.ReadFromJsonAsync<CodeResponse>())!;
        for (var i = 0; i < 5; i++) await Client.PostAsJsonAsync("/api/admin/contact-codes/verify", new { phone = Phone, code = "000000" });
        Assert.Equal(HttpStatusCode.BadRequest, (await Client.PostAsJsonAsync("/api/admin/contact-codes/verify", new { phone = Phone, code = sent.DevCode })).StatusCode);
        // Asking again at once is refused.
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Client.PostAsJsonAsync("/api/admin/contact-codes", new { phone = Phone })).StatusCode);
    }

    [Fact]
    public async Task AccountEmail_NeedsNoCode()
    {
        await SignUp("contact-own");
        Assert.Equal(HttpStatusCode.OK, (await Save(new { inquiryEmail = "contact-own@example.com", inquiryNotifyViaEmail = true })).StatusCode);
    }

    // A blank number means the business phone, which can be changed without a code: the alerts must
    // not follow it to a number nobody confirmed.
    [Fact]
    public async Task ChangingTheBusinessPhone_DoesNotMoveTheAlerts()
    {
        await SignUp("contact-phone");
        using (var db = Db())
            await db.Businesses.Where(b => b.Slug == "contact-phone").ExecuteUpdateAsync(s => s.SetProperty(b => b.Phone, "050-111-0001"));
        Assert.Equal(HttpStatusCode.OK, (await Save(new { phone = "050-222-0002" })).StatusCode);
        var s = await Settings();
        Assert.Equal(("050-222-0002", true, Phone), (s.Phone, s.CancelApprovalNotifyViaWhatsApp, s.CancelApprovalWhatsAppNumber));

        await Refused(new { cancelApprovalWhatsAppNumber = (string?)null }, OwnerContactService.UnconfirmedPhone);
        await Refused(new { inquiryNotifyViaWhatsApp = true }, OwnerContactService.UnconfirmedPhone);
        await ConfirmContact(phone: "050-222-0002");
        Assert.Equal(HttpStatusCode.OK, (await Save(new { cancelApprovalWhatsAppNumber = (string?)null, inquiryNotifyViaWhatsApp = true })).StatusCode);
    }

    [Fact]
    public async Task AFirstBusinessPhone_MovesTheAlertsToTheConfirmedEmail()
    {
        await SignUp("contact-new");
        Assert.Equal(HttpStatusCode.OK, (await Save(new { phone = "050-222-0002" })).StatusCode);
        var s = await Settings();
        Assert.Equal((false, true), (s.CancelApprovalNotifyViaWhatsApp, s.CancelApprovalNotifyViaEmail));
    }
}
