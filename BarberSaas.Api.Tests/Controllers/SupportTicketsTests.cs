using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using BarberSaas.Api.Controllers;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// Owner Support page tickets and the platform admin's answers (SupportController).
public class SupportTicketsTests : IntegrationTestBase
{
    private record RegisterResponse(string? DevCode);
    private record CountResponse(int Count);

    private async Task<string> OwnerToken(string slug)
    {
        var email = $"{slug}@example.com";
        var register = await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Support Shop", email, "password123", slug, AcceptedTerms: true));
        var code = (await register.Content.ReadFromJsonAsync<RegisterResponse>())!.DevCode!;
        var verify = await Client.PostAsJsonAsync("/api/auth/verify-email", new VerifyEmailRequest(email, code));
        return (await verify.Content.ReadFromJsonAsync<LoginResponse>())!.Token;
    }

    private async Task<string> AdminToken()
    {
        var resp = await Client.PostAsJsonAsync("/api/platform-admin/bootstrap",
            new PlatformAdminBootstrapRequest("admin@example.com", "supersecret123", "Admin"));
        return (await resp.Content.ReadFromJsonAsync<PlatformAdminLoginResponse>())!.Token;
    }

    private HttpRequestMessage As(string token, HttpMethod method, string url, object? body = null)
    {
        var req = new HttpRequestMessage(method, url);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body is not null) req.Content = JsonContent.Create(body);
        return req;
    }

    private async Task<SupportController.OwnerTicketDto> Open(string owner, string subject = "Bot is silent", string message = "Customers get no answer")
    {
        var resp = await Client.SendAsync(As(owner, HttpMethod.Post, "/api/admin/support/tickets",
            new { category = "WhatsAppBot", subject, message }));
        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        return (await resp.Content.ReadFromJsonAsync<SupportController.OwnerTicketDto>())!;
    }

    // Google Play: an owner must be able to ask for account deletion from inside the app.
    [Fact]
    public async Task OwnerCanAskToDeleteTheirAccount_WithItsOwnCategory()
    {
        var owner = await OwnerToken("support-delete");

        var resp = await Client.SendAsync(As(owner, HttpMethod.Post, "/api/admin/support/tickets",
            new { category = "DeleteAccount", subject = "Please delete my account", message = "Closing the shop" }));

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        var ticket = (await resp.Content.ReadFromJsonAsync<SupportController.OwnerTicketDto>())!;
        Assert.Equal("DeleteAccount", ticket.Category);
        Assert.Single(Factory.Email.Sent, e => e.Subject.Contains(ticket.Reference) && e.Body.Contains("Delete my account"));
    }

    [Fact]
    public async Task OwnerOpensTicket_EmailsSupport_AndAdminSeesIt()
    {
        var owner = await OwnerToken("support-a");
        var ticket = await Open(owner);

        Assert.Equal("Open", ticket.Status);
        Assert.Equal(6, ticket.Reference.Length);
        Assert.Single(ticket.Messages);
        var email = Assert.Single(Factory.Email.Sent, e => e.Subject.Contains(ticket.Reference));
        Assert.Equal("esayweekpasskey@gmail.com", email.Email);
        Assert.Contains("Customers get no answer", email.Body);
        Assert.Contains("support-a@example.com", email.Body);

        var admin = await AdminToken();
        var list = await (await Client.SendAsync(As(admin, HttpMethod.Get, "/api/platform-admin/support/tickets")))
            .Content.ReadFromJsonAsync<List<SupportController.AdminTicketSummaryDto>>();
        var row = Assert.Single(list!);
        Assert.Equal(ticket.Id, row.Id);
        Assert.Equal(ticket.Reference, row.Reference);
        Assert.Equal("support-a", row.BusinessSlug);
        Assert.False(row.LastFromAdmin);

        var count = await (await Client.SendAsync(As(admin, HttpMethod.Get, "/api/platform-admin/support/open-count")))
            .Content.ReadFromJsonAsync<CountResponse>();
        Assert.Equal(1, count!.Count);
    }

    [Fact]
    public async Task AdminNote_ShowsToOwner_AndEmailsOwner()
    {
        var owner = await OwnerToken("support-b");
        var ticket = await Open(owner);
        var admin = await AdminToken();

        var reply = await Client.SendAsync(As(admin, HttpMethod.Post, $"/api/platform-admin/support/tickets/{ticket.Id}/messages",
            new { text = "Please re-link the number from Settings" }));
        Assert.Equal(HttpStatusCode.OK, reply.StatusCode);

        var mine = await (await Client.SendAsync(As(owner, HttpMethod.Get, "/api/admin/support/tickets")))
            .Content.ReadFromJsonAsync<List<SupportController.OwnerTicketDto>>();
        var messages = Assert.Single(mine!).Messages;
        Assert.Equal(2, messages.Count);
        Assert.True(messages[1].FromAdmin);

        var sent = Assert.Single(Factory.OwnerEmail.Sent, e => e.Email == "support-b@example.com");
        Assert.Contains(ticket.Reference, sent.Subject);
        Assert.Contains("Please re-link the number from Settings", sent.Body);
        Assert.Contains("/admin/support", sent.Body);
    }

    [Fact]
    public async Task OwnerReply_EmailsSupport_ButNotOnClosedTicket()
    {
        var owner = await OwnerToken("support-c");
        var ticket = await Open(owner);

        var reply = await Client.SendAsync(As(owner, HttpMethod.Post, $"/api/admin/support/tickets/{ticket.Id}/messages", new { text = "Still broken" }));
        Assert.Equal(HttpStatusCode.OK, reply.StatusCode);
        Assert.Contains(Factory.Email.Sent, e => e.Subject.StartsWith("Reply on support ticket") && e.Body.Contains("Still broken"));

        var admin = await AdminToken();
        Assert.Equal(HttpStatusCode.OK, (await Client.SendAsync(As(admin, HttpMethod.Post, $"/api/platform-admin/support/tickets/{ticket.Id}/close"))).StatusCode);

        var closed = await Client.SendAsync(As(owner, HttpMethod.Post, $"/api/admin/support/tickets/{ticket.Id}/messages", new { text = "Hello?" }));
        Assert.Equal(HttpStatusCode.Conflict, closed.StatusCode);

        // An admin note reopens it.
        await Client.SendAsync(As(admin, HttpMethod.Post, $"/api/platform-admin/support/tickets/{ticket.Id}/messages", new { text = "One more thing" }));
        using var db = Db();
        Assert.Equal(SupportTicketStatus.Open, (await db.SupportTickets.SingleAsync(t => t.Id == ticket.Id)).Status);
    }

    [Fact]
    public async Task OwnerCannotSeeOrAnswerAnotherBusinessesTicket()
    {
        var a = await OwnerToken("support-d1");
        var b = await OwnerToken("support-d2");
        var ticket = await Open(a);

        var list = await (await Client.SendAsync(As(b, HttpMethod.Get, "/api/admin/support/tickets")))
            .Content.ReadFromJsonAsync<List<SupportController.OwnerTicketDto>>();
        Assert.Empty(list!);
        var reply = await Client.SendAsync(As(b, HttpMethod.Post, $"/api/admin/support/tickets/{ticket.Id}/messages", new { text = "hi" }));
        Assert.Equal(HttpStatusCode.NotFound, reply.StatusCode);
    }

    [Fact]
    public async Task OwnerCannotUseAdminEndpoints()
    {
        var owner = await OwnerToken("support-e");
        var ticket = await Open(owner);
        var resp = await Client.SendAsync(As(owner, HttpMethod.Post, $"/api/platform-admin/support/tickets/{ticket.Id}/messages", new { text = "x" }));
        Assert.True(resp.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden);
    }

    [Theory]
    [InlineData(null, "Subject", "Message")]
    [InlineData("1", "Subject", "Message")]
    [InlineData("Nonsense", "Subject", "Message")]
    [InlineData("Other", "   ", "Message")]
    [InlineData("Other", "Subject", "  ")]
    public async Task CreateTicket_RejectsBadInput(string? category, string subject, string message)
    {
        var owner = await OwnerToken("support-f");
        var resp = await Client.SendAsync(As(owner, HttpMethod.Post, "/api/admin/support/tickets", new { category, subject, message }));
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.DoesNotContain(Factory.Email.Sent, e => e.Subject.Contains("support ticket"));
    }

    [Fact]
    public async Task CreateTicket_LimitedPerDay()
    {
        var owner = await OwnerToken("support-g");
        for (var i = 0; i < SupportController.MaxTicketsPerDay; i++) await Open(owner, $"Subject {i}");
        var resp = await Client.SendAsync(As(owner, HttpMethod.Post, "/api/admin/support/tickets",
            new { category = "Other", subject = "One too many", message = "x" }));
        Assert.Equal((HttpStatusCode)429, resp.StatusCode);
    }

    [Fact]
    public async Task Contact_ReturnsSupportEmail_AndNoPhoneByDefault()
    {
        var owner = await OwnerToken("support-h");
        var contact = await (await Client.SendAsync(As(owner, HttpMethod.Get, "/api/admin/support/contact")))
            .Content.ReadFromJsonAsync<SupportController.SupportContactDto>();
        Assert.Equal("esayweekpasskey@gmail.com", contact!.Email);
        Assert.Null(contact.Phone);
    }
}
