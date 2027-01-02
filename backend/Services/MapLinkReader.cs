using System.Text.RegularExpressions;

namespace BarberSaas.Api.Services;

// The point behind a Google Maps, Waze or Apple Maps link. A short one (maps.app.goo.gl) is followed
// to the full link it leads to. Only https addresses of these services are ever opened, at every step,
// so an owner can't make the server call anything else.
public partial class MapLinkReader(HttpClient http)
{
    private const int MaxSteps = 5;

    [GeneratedRegex(@"^(?:[a-z0-9-]+\.)*(?:google\.(?:com?\.)?[a-z]{2,3}|goo\.gl|waze\.com|apple\.com)$")]
    private static partial Regex KnownHost();

    public static bool IsMapLink(Uri uri) => uri.Scheme == Uri.UriSchemeHttps && uri.IsDefaultPort && KnownHost().IsMatch(uri.Host.ToLowerInvariant());

    public async Task<(double Lat, double Lng)?> PointOfAsync(string? url, CancellationToken stop)
    {
        if (url is null || url.Length > 2000 || !Uri.TryCreate(url.Trim(), UriKind.Absolute, out var at)) return null;
        if (at.Scheme == Uri.UriSchemeHttp) at = new UriBuilder(at) { Scheme = Uri.UriSchemeHttps, Port = 443 }.Uri;
        try
        {
            for (var step = 0; step < MaxSteps && IsMapLink(at); step++)
            {
                if (PlaceFinder.FromMapUrl(at.AbsoluteUri) is { } point) return point;
                // The address is all that is needed, never the page.
                using var answer = await http.GetAsync(at, HttpCompletionOption.ResponseHeadersRead, stop);
                if (answer.Headers.Location is not { } next) return null;
                at = new Uri(at, next);
            }
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or UriFormatException) { }
        return null;
    }
}
