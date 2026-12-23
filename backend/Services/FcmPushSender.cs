using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace BarberSaas.Api.Services;

// Phone notifications through Firebase Cloud Messaging (HTTP v1). Registered only when
// Firebase:ServiceAccount is set: the whole JSON key file of a service account, from the Firebase
// console (Project settings > Service accounts). It is a secret; the app's own google-services.json
// is a different file.
public class FcmPushSender(IHttpClientFactory httpFactory, IConfiguration config) : IPushSender, IDisposable
{
    private const string TokenUrl = "https://oauth2.googleapis.com/token";

    private readonly SemaphoreSlim gate = new(1, 1);
    private (string Value, DateTime Until)? access;

    public bool Enabled => true;

    public async Task<bool> SendAsync(string token, string title, string text, string url)
    {
        using var account = JsonDocument.Parse(config["Firebase:ServiceAccount"]!);
        var project = account.RootElement.GetProperty("project_id").GetString();
        var http = httpFactory.CreateClient(nameof(FcmPushSender));
        using var request = new HttpRequestMessage(HttpMethod.Post, $"https://fcm.googleapis.com/v1/projects/{project}/messages:send");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await AccessTokenAsync(http, account.RootElement));
        request.Content = JsonContent.Create(new
        {
            message = new
            {
                token,
                notification = new { title, body = text },
                data = new { url },
                android = new { priority = "high", notification = new { channel_id = "torlink" } },
                apns = new { payload = new { aps = new { sound = "default" } } },
            },
        });
        using var response = await http.SendAsync(request);
        if (response.IsSuccessStatusCode) return true;
        var error = await response.Content.ReadAsStringAsync();
        if (response.StatusCode == HttpStatusCode.NotFound && error.Contains("UNREGISTERED")) return false;
        throw new HttpRequestException($"Firebase answered {(int)response.StatusCode}: {TextCut.Cut(error, 500)}");
    }

    // Google's service-account sign-in: a JWT signed with the account's key, exchanged for a token
    // that works for an hour.
    private async Task<string> AccessTokenAsync(HttpClient http, JsonElement account)
    {
        await gate.WaitAsync();
        try
        {
            if (access is { } kept && kept.Until > DateTime.UtcNow) return kept.Value;
            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var unsigned = Part(new { alg = "RS256", typ = "JWT" }) + "." + Part(new
            {
                iss = account.GetProperty("client_email").GetString(),
                scope = "https://www.googleapis.com/auth/firebase.messaging",
                aud = TokenUrl,
                iat = now,
                exp = now + 3600,
            });
            using var rsa = RSA.Create();
            rsa.ImportFromPem(account.GetProperty("private_key").GetString());
            var signature = rsa.SignData(Encoding.ASCII.GetBytes(unsigned), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);

            using var response = await http.PostAsync(TokenUrl, new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "urn:ietf:params:oauth:grant-type:jwt-bearer",
                ["assertion"] = $"{unsigned}.{Base64Url(signature)}",
            }));
            if (!response.IsSuccessStatusCode)
                throw new HttpRequestException($"Google refused the Firebase service account: {(int)response.StatusCode}");
            var body = await response.Content.ReadFromJsonAsync<JsonElement>();
            var value = body.GetProperty("access_token").GetString()!;
            access = (value, DateTime.UtcNow.AddSeconds(body.GetProperty("expires_in").GetInt32() - 60));
            return value;
        }
        finally { gate.Release(); }
    }

    private static string Part(object value) => Base64Url(JsonSerializer.SerializeToUtf8Bytes(value));
    private static string Base64Url(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public void Dispose() => gate.Dispose();
}
