using System.Collections.Concurrent;
using BarberSaas.Api.Services;

namespace BarberSaas.Api.Tests.Fakes;

// Records phone notifications. Off unless a test turns it on, like production without
// Firebase:ServiceAccount.
public class FakePushSender : IPushSender
{
    public record SentPush(string Token, string Title, string Text, string Url);

    public ConcurrentQueue<SentPush> Sent { get; } = [];
    public HashSet<string> GoneTokens { get; } = [];
    public bool Enabled { get; set; }

    public Task<bool> SendAsync(string token, string title, string text, string url)
    {
        if (GoneTokens.Contains(token)) return Task.FromResult(false);
        Sent.Enqueue(new SentPush(token, title, text, url));
        return Task.FromResult(true);
    }
}
