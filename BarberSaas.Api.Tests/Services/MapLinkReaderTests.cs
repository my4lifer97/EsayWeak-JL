using System.Net;
using BarberSaas.Api.Services;
using Xunit;

namespace BarberSaas.Api.Tests.Services;

public class MapLinkReaderTests
{
    private class Steps(Dictionary<string, string> to) : HttpMessageHandler
    {
        public readonly List<string> Opened = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken stop)
        {
            Opened.Add(request.RequestUri!.AbsoluteUri);
            var answer = new HttpResponseMessage(HttpStatusCode.Found);
            if (to.TryGetValue(request.RequestUri.AbsoluteUri, out var next)) answer.Headers.Location = new Uri(next);
            return Task.FromResult(answer);
        }
    }

    [Fact]
    public async Task A_short_link_is_followed_to_its_point()
    {
        var steps = new Steps(new() { ["https://maps.app.goo.gl/abc"] = "https://www.google.com/maps/place/Shop/@32.1,34.1,17z/data=!3d32.79!4d34.98" });
        Assert.Equal((32.79, 34.98), await new MapLinkReader(new HttpClient(steps)).PointOfAsync("https://maps.app.goo.gl/abc", default));
    }

    [Theory]
    [InlineData("http://localhost:5280/api/admin/settings")]
    [InlineData("https://169.254.169.254/latest")]
    [InlineData("https://google.com.evil.example/x")]
    [InlineData("https://maps.app.goo.gl:8443/x")]
    [InlineData("file:///etc/passwd")]
    [InlineData("not a link")]
    public async Task Nothing_but_the_map_services_is_opened(string url)
    {
        var steps = new Steps([]);
        Assert.Null(await new MapLinkReader(new HttpClient(steps)).PointOfAsync(url, default));
        Assert.Empty(steps.Opened);
    }

    [Fact]
    public async Task A_link_that_leads_elsewhere_is_not_followed_there()
    {
        var steps = new Steps(new() { ["https://goo.gl/maps/x"] = "https://internal.example/secret" });
        Assert.Null(await new MapLinkReader(new HttpClient(steps)).PointOfAsync("https://goo.gl/maps/x", default));
        Assert.Equal(["https://goo.gl/maps/x"], steps.Opened);
    }
}
