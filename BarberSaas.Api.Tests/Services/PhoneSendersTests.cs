using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using BarberSaas.Api.Services;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace BarberSaas.Api.Tests.Services;

// What is really sent to Firebase (FcmPushSender) and Sendy (SendySmsSender), against a stub.
public class PhoneSendersTests
{
    private class Stub(Func<HttpRequestMessage, HttpResponseMessage> answer) : HttpMessageHandler, IHttpClientFactory
    {
        public List<(HttpRequestMessage Request, string Body)> Calls { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
        {
            Calls.Add((request, request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancel)));
            return answer(request);
        }
        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);
    }

    private static HttpResponseMessage Answer(HttpStatusCode status, string body) => new(status) { Content = new StringContent(body, null, "application/json") };
    private static IConfiguration Config(params (string, string)[] values) =>
        new ConfigurationBuilder().AddInMemoryCollection(values.ToDictionary(v => v.Item1, v => (string?)v.Item2)).Build();

    private static IConfiguration Firebase()
    {
        using var rsa = RSA.Create(2048);
        return Config(("Firebase:ServiceAccount", JsonSerializer.Serialize(new { project_id = "demo", client_email = "bot@demo.example", private_key = rsa.ExportPkcs8PrivateKeyPem() })));
    }

    [Fact]
    public async Task Firebase_SignsInOnce_AndSendsTheNote()
    {
        var http = new Stub(r => r.RequestUri!.Host == "oauth2.googleapis.com" ? Answer(HttpStatusCode.OK, """{"access_token":"abc","expires_in":3600}""") : Answer(HttpStatusCode.OK, "{}"));
        using var sender = new FcmPushSender(http, Firebase());
        Assert.True(await sender.SendAsync("phone", "Title", "Text", "/account/home"));
        Assert.True(await sender.SendAsync("phone2", "Title", "Text", "/account/home"));

        Assert.Equal(3, http.Calls.Count);
        var (request, body) = http.Calls[1];
        Assert.Equal("https://fcm.googleapis.com/v1/projects/demo/messages:send", request.RequestUri!.ToString());
        Assert.Equal("Bearer abc", request.Headers.Authorization!.ToString());
        var message = JsonDocument.Parse(body).RootElement.GetProperty("message");
        Assert.Equal("phone", message.GetProperty("token").GetString());
        Assert.Equal("Text", message.GetProperty("notification").GetProperty("body").GetString());
        Assert.Equal("/account/home", message.GetProperty("data").GetProperty("url").GetString());
    }

    [Theory]
    [InlineData(HttpStatusCode.NotFound, """{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}""", true)]
    [InlineData(HttpStatusCode.ServiceUnavailable, "{}", false)]
    public async Task Firebase_ForgetsOnlyPhonesThatAreGone(HttpStatusCode status, string body, bool gone)
    {
        var http = new Stub(r => r.RequestUri!.Host == "oauth2.googleapis.com" ? Answer(HttpStatusCode.OK, """{"access_token":"abc","expires_in":3600}""") : Answer(status, body));
        using var sender = new FcmPushSender(http, Firebase());
        if (gone) Assert.False(await sender.SendAsync("phone", "T", "B", "/"));
        else await Assert.ThrowsAsync<HttpRequestException>(() => sender.SendAsync("phone", "T", "B", "/"));
    }

    private static ExpoPushSender Expo(Stub http) => new(http, NullLogger<ExpoPushSender>.Instance);

    [Fact]
    public async Task AnExpoPhone_GoesThroughExpo_AndOthersThroughFirebase()
    {
        var http = new Stub(r => r.RequestUri!.Host switch
        {
            "exp.host" => Answer(HttpStatusCode.OK, """{"data":{"status":"ok","id":"t1"}}"""),
            "oauth2.googleapis.com" => Answer(HttpStatusCode.OK, """{"access_token":"abc","expires_in":3600}"""),
            _ => Answer(HttpStatusCode.OK, "{}"),
        });
        using var firebase = new FcmPushSender(http, Firebase());
        var sender = new PushRouter(Expo(http), firebase);
        Assert.True(await sender.SendAsync("ExponentPushToken[x]", "Title", "Text", "/admin/appointments/1"));
        var (request, body) = Assert.Single(http.Calls);
        Assert.Equal("https://exp.host/--/api/v2/push/send", request.RequestUri!.ToString());
        var sent = JsonDocument.Parse(body).RootElement;
        Assert.Equal(("ExponentPushToken[x]", "Title", "Text", "default", "/admin/appointments/1"),
            (sent.GetProperty("to").GetString(), sent.GetProperty("title").GetString(), sent.GetProperty("body").GetString(),
             sent.GetProperty("sound").GetString(), sent.GetProperty("data").GetProperty("url").GetString()));

        Assert.True(await sender.SendAsync("phone", "Title", "Text", "/"));
        Assert.Equal("fcm.googleapis.com", http.Calls[^1].Request.RequestUri!.Host);
    }

    [Theory]
    [InlineData(HttpStatusCode.OK, """{"data":{"status":"error","details":{"error":"DeviceNotRegistered"}}}""", true)]
    [InlineData(HttpStatusCode.OK, """{"data":{"status":"error","details":{"error":"InvalidCredentials"}}}""", false)]
    [InlineData(HttpStatusCode.OK, """{"data":{"status":"error"}}""", false)]
    [InlineData(HttpStatusCode.BadGateway, "no", false)]
    public async Task Expo_ForgetsOnlyPhonesThatAreGone(HttpStatusCode status, string body, bool gone)
    {
        var sender = Expo(new Stub(_ => Answer(status, body)));
        if (gone) Assert.False(await sender.SendAsync("ExponentPushToken[x]", "T", "B", "/"));
        else await Assert.ThrowsAsync<HttpRequestException>(() => sender.SendAsync("ExponentPushToken[x]", "T", "B", "/"));
    }

    [Fact]
    public async Task Sendy_GetsATransactionalMessage_AndAnErrorIsNotSwallowed()
    {
        var status = HttpStatusCode.Accepted;
        var http = new Stub(_ => Answer(status, "{}"));
        var sender = new SendySmsSender(http.CreateClient(""), Config(("Sendy:ApiKey", "key"), ("Sendy:From", "Torlink")));
        await sender.SendAsync("0501234567", "123456");
        var body = JsonDocument.Parse(http.Calls[0].Body).RootElement;
        Assert.Equal(("+972501234567", "Torlink", "123456", "transactional"),
            (body.GetProperty("to").GetString(), body.GetProperty("from").GetString(), body.GetProperty("body").GetString(), body.GetProperty("mode").GetString()));

        status = HttpStatusCode.Unauthorized;
        await Assert.ThrowsAsync<HttpRequestException>(() => sender.SendAsync("0501234567", "123456"));
    }

    [Theory]
    [InlineData("EN")]
    [InlineData("AR")]
    [InlineData("HE")]
    public void TheSmsCode_FitsOneMessage(string lang) =>
        Assert.InRange(I18nService.T(lang, "sms.loginCode", new() { ["code"] = "123456", ["businessName"] = Brand.Name }).Length, 20, 70);
}
