using System.Net.Http.Json;
using System.Text.Json;

namespace BarberSaas.Api.Services;

// Phone notifications to the Expo app (mobile/), through Expo's push service: it passes them on to
// Apple or Google. Needs no key of ours; the phone's address looks like ExponentPushToken[...].
public class ExpoPushSender(IHttpClientFactory httpFactory, ILogger<ExpoPushSender> logger) : IPushSender
{
    private const string SendUrl = "https://exp.host/--/api/v2/push/send";

    public bool Enabled => true;

    public static bool Takes(string token) => token.StartsWith("ExponentPushToken[") || token.StartsWith("ExpoPushToken[");

    public async Task<bool> SendAsync(string token, string title, string text, string url)
    {
        using var response = await httpFactory.CreateClient(nameof(ExpoPushSender)).PostAsJsonAsync(SendUrl,
            new { to = token, title, body = text, data = new { url }, sound = "default", priority = "high", channelId = "torlink" });
        var body = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
            throw new HttpRequestException($"Expo answered {(int)response.StatusCode}: {TextCut.Cut(body, 500)}");
        using var answer = JsonDocument.Parse(body);
        var ticket = answer.RootElement.GetProperty("data");
        if (ticket.GetProperty("status").GetString() == "ok")
        {
            // Whether Apple took it can be asked later at /push/getReceipts with this id.
            logger.LogInformation("Expo took a push notification: {Ticket}", ticket.GetProperty("id").GetString());
            return true;
        }
        var error = ticket.TryGetProperty("details", out var details) && details.TryGetProperty("error", out var code) ? code.GetString() : null;
        if (error == "DeviceNotRegistered") return false;
        // Not Expo's own message: it repeats the phone's address.
        throw new HttpRequestException($"Expo refused a push notification: {error ?? "no reason given"}");
    }
}

// Each phone through the service its address belongs to.
public class PushRouter(ExpoPushSender expo, FcmPushSender firebase) : IPushSender
{
    public bool Enabled => true;

    public Task<bool> SendAsync(string token, string title, string text, string url) =>
        ExpoPushSender.Takes(token) ? expo.SendAsync(token, title, text, url)
        : firebase.SendAsync(token, title, text, url);
}
