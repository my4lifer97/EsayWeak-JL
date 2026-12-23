using System.Net.Http.Headers;
using System.Net.Http.Json;

namespace BarberSaas.Api.Services;

// Text messages through Sendy (https://sendy.co.il/docs), an Israeli provider: about 0.06 ILS each,
// where Twilio charges $0.26 to Israel. Registered when Sendy:ApiKey is set; Sendy:From is a sender
// approved in Sendy's own panel. One credit covers 201 characters.
public class SendySmsSender(HttpClient http, IConfiguration config) : IOtpSender
{
    public async Task SendAsync(string phone, string text)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://sendy.co.il/api/v1/messages");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", config["Sendy:ApiKey"]);
        request.Content = JsonContent.Create(new
        {
            to = PhoneNormalizer.ToE164(phone),
            from = config["Sendy:From"],
            body = text,
            // Their default is marketing, which someone who opted out of adverts would not get.
            mode = "transactional",
        });
        using var response = await http.SendAsync(request);
        // The answer may repeat the phone number, so only its status reaches the log.
        if (!response.IsSuccessStatusCode) throw new HttpRequestException($"Sendy answered {(int)response.StatusCode}");
    }
}
