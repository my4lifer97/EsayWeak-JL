using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using BarberSaas.Api.DTOs;
using Xunit;

namespace BarberSaas.Api.Tests.Controllers;

// The chatbot is gone: the bridge still reports every message it sees, and nothing is answered or kept.
public class WhatsAppBridgeInboundTests : IntegrationTestBase
{
    private async Task<HttpResponseMessage> Post(string path, object body, string? secret = TestWebApplicationFactory.BridgeSecret)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, $"/api/whatsapp/bridge/{path}") { Content = JsonContent.Create(body) };
        if (secret is not null) req.Headers.Add("X-Bridge-Secret", secret);
        return await Client.SendAsync(req);
    }

    [Fact]
    public async Task AMessage_IsNotAnswered_AndNotKept()
    {
        await Client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Shop", "no-bot@example.com", "password123", "no-bot", AcceptedTerms: true));
        string businessId;
        using (var db = Db()) businessId = db.Businesses.Single(b => b.Slug == "no-bot").Id;

        foreach (var message in new[] { "hi", "1", "cancel", new string('x', 30_000) })
        {
            var resp = await Post("inbound", new { businessId, fromPhone = "+972501234567", profileName = "Dana", message, media = (object?)null });
            Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
            Assert.Equal(JsonValueKind.Null, (await resp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("reply").ValueKind);
        }

        var wanted = await (await Post("media-wanted", new { businessId, fromPhone = "+972501234567" })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(wanted.GetProperty("wanted").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, (await Post("outgoing", new { businessId, toPhone = "+972501234567", message = "hello" })).StatusCode);
        using var after = Db();
        Assert.False(after.ChatMessages.Any());
        Assert.False(after.WhatsAppConversationStates.Any());
    }

    [Theory]
    [InlineData("inbound")]
    [InlineData("media-wanted")]
    [InlineData("outgoing")]
    public async Task WithoutTheSecret_Is401(string path)
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(path, new { }, null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(path, new { }, "wrong")).StatusCode);
    }
}
