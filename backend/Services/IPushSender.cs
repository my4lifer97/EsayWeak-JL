namespace BarberSaas.Api.Services;

public interface IPushSender
{
    bool Enabled { get; }
    // False when the phone no longer has the app, so its token should be forgotten.
    Task<bool> SendAsync(string token, string title, string text, string url);
}

public class DevPushSender : IPushSender
{
    public bool Enabled => false;
    public Task<bool> SendAsync(string token, string title, string text, string url) => Task.FromResult(true);
}
