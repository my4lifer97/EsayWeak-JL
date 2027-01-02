using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace BarberSaas.Api.Services;

// OpenAI's moderation endpoint: free, and by its data page nothing sent there is kept or trained on
// (https://developers.openai.com/api/docs/guides/your-data). Off without a key. Moderation:ApiKey is
// separate from OpenAI:ApiKey because that one also turns on the WhatsApp chatbot's AI layer.
public class OpenAiPictureCheck(HttpClient http, IConfiguration config) : IPictureCheck
{
    private const int Tries = 3;

    // From which score (0 to 1) a picture is refused. Our own limits and not the service's `flagged`:
    // salons, tattoo studios and clinics show bare skin and small wounds. Moderation:Limits:{name} changes one.
    private static readonly Dictionary<string, double> Limits = new()
    {
        ["sexual"] = 0.5, ["violence"] = 0.7, ["violence/graphic"] = 0.5,
        ["self-harm"] = 0.5, ["self-harm/intent"] = 0.5, ["self-harm/instructions"] = 0.5,
    };

    private string? Key => config["Moderation:ApiKey"] is { Length: > 0 } own ? own : config["OpenAI:ApiKey"];
    public bool Enabled => !string.IsNullOrEmpty(Key);

    public async Task<string?> FindAsync(byte[] picture, string contentType, CancellationToken ct)
    {
        var body = new
        {
            model = "omni-moderation-latest",
            input = new[] { new { type = "image_url", image_url = new { url = $"data:{contentType};base64,{Convert.ToBase64String(picture)}" } } },
        };
        for (var i = 1; ; i++)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.openai.com/v1/moderations") { Content = JsonContent.Create(body) };
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Key);
            using var response = await http.SendAsync(request, ct);
            if (i < Tries && (response.StatusCode == HttpStatusCode.TooManyRequests || (int)response.StatusCode >= 500))
            {
                var wait = response.Headers.RetryAfter?.Delta ?? TimeSpan.FromSeconds(i);
                await Task.Delay(wait < TimeSpan.FromSeconds(5) ? wait : TimeSpan.FromSeconds(5), ct);
                continue;
            }
            if (!response.IsSuccessStatusCode) throw new HttpRequestException($"Moderation answered {(int)response.StatusCode}", null, response.StatusCode);
            using var answer = JsonDocument.Parse(await response.Content.ReadAsStreamAsync(ct));
            var scores = answer.RootElement.GetProperty("results")[0].GetProperty("category_scores");
            foreach (var (name, limit) in Limits)
                // A score that is missing throws: better not checked than let through.
                if (scores.GetProperty(name).GetDouble() >= config.GetValue($"Moderation:Limits:{name}", limit)) return name;
            return null;
        }
    }
}
