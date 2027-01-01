using System.Security.Claims;
using BarberSaas.Api.Data;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

[ApiController]
[Route("api/businesses")]
public class BusinessesController(AppDbContext db, FollowService followService, BookingRules bookingRules) : ControllerBase
{
    private string? CustomerAccountId =>
        User.FindFirst("type")?.Value == "customer" ? User.FindFirstValue(ClaimTypes.NameIdentifier) : null;

    // Public business directory. Base filter: listed businesses whose subscription hasn't expired.
    // Filters (query / businessTypeKey / city) and sort combine; results are paged.
    [HttpGet("search")]
    public async Task<IActionResult> Search(
        [FromQuery] string? query,
        [FromQuery] string? businessTypeKey,
        [FromQuery] string? city,
        [FromQuery] string? sort,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        page = Math.Clamp(page, 1, 100_000); // (page - 1) * pageSize overflowed into a 500 (QA run 6)
        pageSize = Math.Clamp(pageSize, 1, 50);

        // Only businesses that take bookings: a disabled one or an ended trial used to stay listed.
        // And only verified sign-ups: one with an unconfirmed (or mistyped) email was listed (QA run 7).
        // Nor one that blocked this customer.
        var q = db.Businesses.Where(b => b.IsListed && b.EmailVerified).Where(bookingRules.AcceptsBookingsQuery()).NotBlocking(db, CustomerAccountId);

        // Case-insensitive substring / exact match via lower() rather than EF.Functions.ILike --
        // ILike is Npgsql-only and can't run under the SQLite provider the tests use. lower()
        // translates on both, treats the user's input literally (no % / _ wildcard injection),
        // and stays case-insensitive on Postgres.
        if (!string.IsNullOrWhiteSpace(query))
        {
            var term = query.Trim().ToLower();
            q = q.Where(b =>
                b.Name.ToLower().Contains(term) ||
                b.Slug.ToLower().Contains(term) ||
                (b.Description != null && b.Description.ToLower().Contains(term)));
        }

        if (!string.IsNullOrWhiteSpace(businessTypeKey))
            q = q.Where(b => b.BusinessType != null && b.BusinessType.Key == businessTypeKey);

        if (!string.IsNullOrWhiteSpace(city))
        {
            var names = PlaceFinder.NamesOf(city);
            q = q.Where(b => b.City != null && names.Contains(b.City.Trim().ToLower()));
        }

        // Every sort ends on the unique Id: rows that tie (same name, same rating) have no stable
        // order in Postgres, so "Load more" repeated some businesses and skipped others (QA run 3).
        q = sort switch
        {
            "popular" => q.OrderByDescending(b => b.Follows.Count).ThenBy(b => b.Name).ThenBy(b => b.Id),
            "newest" => q.OrderByDescending(b => b.CreatedAt).ThenBy(b => b.Id),
            "name" => q.OrderBy(b => b.Name).ThenBy(b => b.Id),
            // default: highest-rated first, then most-reviewed, then alphabetical.
            _ => q.OrderByDescending(b => b.RatingAverage).ThenByDescending(b => b.RatingCount).ThenBy(b => b.Name).ThenBy(b => b.Id),
        };

        var total = await q.CountAsync();

        var accountId = CustomerAccountId;
        var rows = await q
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(b => new
            {
                b.Slug, b.Name, b.Description, b.Logo, b.Language,
                BusinessTypeKey = b.BusinessType != null ? b.BusinessType.Key : null,
                b.City, b.RatingAverage, b.RatingCount,
                FollowerCount = b.Follows.Count,
                IsFollowed = accountId != null && b.Follows.Any(f => f.CustomerAccountId == accountId),
            })
            .ToListAsync();

        var items = rows.Select(b => new BusinessSearchResultDto(
            b.Slug, b.Name, b.Description, b.Logo, b.Language.ToString(), b.IsFollowed,
            b.BusinessTypeKey, b.City, b.RatingAverage, b.RatingCount, b.FollowerCount)).ToList();

        return Ok(new PagedResult<BusinessSearchResultDto>(items, page, pageSize, total, page * pageSize < total));
    }

    private const double NearKm = 60;
    private const int NearCount = 20;

    // The listed businesses closest to the customer, nearest first. The position is only used for
    // this answer and never stored.
    // ponytail: measures every listed business in memory; put a lat/lng box in the query past a few thousand.
    [HttpPost("near")]
    [SkipActivityLog]
    public async Task<IActionResult> Near([FromBody] NearRequest req)
    {
        if (!PlaceFinder.IsPoint(req.Lat, req.Lng)) return BadRequest(new { error = "Invalid request" });
        var places = await db.Businesses.Where(b => b.IsListed && b.EmailVerified).Where(bookingRules.AcceptsBookingsQuery()).NotBlocking(db, CustomerAccountId)
            .Where(b => b.Latitude != null || b.City != null)
            .Where(b => req.BusinessTypeKey == null || b.BusinessType!.Key == req.BusinessTypeKey)
            .Select(b => new { b.Id, b.City, b.Latitude, b.Longitude }).ToListAsync();

        var near = places
            .Select(b => (b.Id, Exact: b.Latitude is not null && b.Longitude is not null,
                At: b.Latitude is { } lat && b.Longitude is { } lng ? (lat, lng) : PlaceFinder.OfCity(b.City)))
            .Where(b => b.At is not null)
            .Select(b => (b.Id, b.Exact, Km: PlaceFinder.Km(req.Lat, req.Lng, b.At!.Value.Item1, b.At.Value.Item2)))
            .Where(b => b.Km <= NearKm)
            .OrderBy(b => b.Km).ThenBy(b => b.Id).Take(NearCount).ToList();

        var rows = await Results(near.Select(b => b.Id).ToList(), CustomerAccountId);
        return Ok(near.Where(b => rows.ContainsKey(b.Id)).Select(b => new NearBusinessDto(rows[b.Id], Math.Round(b.Km, 1), !b.Exact)));
    }

    private const int MapCount = 100;

    // The map: the businesses inside what the customer sees, or everywhere for what they typed or
    // for the ones they follow. Closest first. Positions are used for this answer only.
    [HttpPost("map")]
    [SkipActivityLog]
    public async Task<IActionResult> Map([FromBody] MapRequest req)
    {
        var hasFrom = req.FromLat is not null && req.FromLng is not null;
        if (!PlaceFinder.IsPoint(req.Lat, req.Lng) || !double.IsFinite(req.Km) || hasFrom && !PlaceFinder.IsPoint(req.FromLat!.Value, req.FromLng!.Value))
            return BadRequest(new { error = "Invalid request" });
        var accountId = CustomerAccountId;
        var text = req.Query?.Trim().ToLower() ?? "";
        var everywhere = !req.InView && (text != "" || req.Mine || req.Km >= 20_000 || !string.IsNullOrWhiteSpace(req.City));
        // Followed ones as in the followed list: also those not listed for everyone.
        var q = req.Mine
            ? db.Businesses.Where(b => b.EmailVerified && accountId != null && b.Follows.Any(f => f.CustomerAccountId == accountId))
            : db.Businesses.Where(b => b.IsListed && b.EmailVerified).Where(bookingRules.AcceptsBookingsQuery());
        q = q.NotBlocking(db, accountId);
        if (!string.IsNullOrWhiteSpace(req.BusinessTypeKey)) q = q.Where(b => b.BusinessType!.Key == req.BusinessTypeKey);
        if (!string.IsNullOrWhiteSpace(req.City))
        {
            var names = PlaceFinder.NamesOf(req.City);
            q = q.Where(b => b.City != null && names.Contains(b.City.Trim().ToLower()));
        }
        if (text != "")
        {
            var towns = PlaceFinder.NamesFrom(text);
            q = q.Where(b => b.Name.ToLower().Contains(text) || b.Slug.ToLower().Contains(text) || (b.Description != null && b.Description.ToLower().Contains(text))
                || (b.City != null && (b.City.ToLower().Contains(text) || towns.Contains(b.City.Trim().ToLower())))
                || (b.AddressLine != null && b.AddressLine.ToLower().Contains(text)));
        }

        // In the view by the distance from its middle; in order by the distance from the customer.
        var (nearLat, nearLng) = hasFrom ? (req.FromLat!.Value, req.FromLng!.Value) : (req.Lat, req.Lng);
        var found = (await q.Select(b => new { b.Id, b.Name, b.City, b.Latitude, b.Longitude }).ToListAsync())
            .Select(b => (b.Id, b.Name, Exact: b.Latitude is not null && b.Longitude is not null,
                At: b.Latitude is { } lat && b.Longitude is { } lng ? (lat, lng) : PlaceFinder.OfCity(b.City)))
            .Select(b => (b.Id, b.Name, b.Exact, b.At, Km: b.At is { } p ? PlaceFinder.Km(nearLat, nearLng, p.Item1, p.Item2) : double.MaxValue))
            .Where(b => everywhere || b.At is { } p && PlaceFinder.Km(req.Lat, req.Lng, p.Item1, p.Item2) <= req.Km)
            // A name that starts with what was typed comes first, as people expect from a search box.
            .OrderBy(b => text != "" && !b.Name.StartsWith(text, StringComparison.OrdinalIgnoreCase)).ThenBy(b => b.Km).ThenBy(b => b.Id).Take(MapCount).ToList();

        var ids = found.Select(b => b.Id).ToList();
        var rows = await Results(ids, accountId);
        var items = found.Where(b => rows.ContainsKey(b.Id)).Select(b => new MapBusinessDto(rows[b.Id], b.At?.Item1, b.At?.Item2, !b.Exact,
            hasFrom && b.At is { } p ? Math.Round(PlaceFinder.Km(req.FromLat!.Value, req.FromLng!.Value, p.Item1, p.Item2), 1) : null)).ToList();
        return Ok(new MapAnswerDto(items, PlaceFinder.Search(text, req.Lang), hasFrom ? PlaceFinder.Nearest(req.FromLat!.Value, req.FromLng!.Value, req.Lang) : null));
    }

    private Task<Dictionary<string, BusinessSearchResultDto>> Results(List<string> ids, string? accountId) =>
        db.Businesses.Where(b => ids.Contains(b.Id))
            .Select(b => new
            {
                b.Id,
                Dto = new BusinessSearchResultDto(b.Slug, b.Name, b.Description, b.Logo, b.Language.ToString(),
                    accountId != null && b.Follows.Any(f => f.CustomerAccountId == accountId),
                    b.BusinessType != null ? b.BusinessType.Key : null,
                    b.City, b.RatingAverage, b.RatingCount, b.Follows.Count),
            })
            .ToDictionaryAsync(b => b.Id, b => b.Dto);

    // Distinct cities among listed businesses that take bookings -- backs the /browse city filter.
    [HttpGet("cities")]
    public async Task<IActionResult> GetCities()
    {
        var cities = await db.Businesses
            .Where(b => b.IsListed && b.EmailVerified && b.City != null && b.City != "")
            .Where(bookingRules.AcceptsBookingsQuery())
            .Select(b => b.City!.Trim())
            .Distinct()
            .OrderBy(c => c)
            .ToListAsync();

        return Ok(cities);
    }

    [HttpGet("followed")]
    [Authorize(Policy = "CustomerOnly")]
    public async Task<IActionResult> GetFollowed()
    {
        var results = await db.Follows
            .Where(f => f.CustomerAccountId == CustomerAccountId && f.Business.EmailVerified
                && !db.AppChatBlocks.Any(b => b.BusinessId == f.BusinessId && b.CustomerAccountId == f.CustomerAccountId))
            .OrderByDescending(f => f.CreatedAt)
            .Select(f => new BusinessSearchResultDto(
                f.Business.Slug, f.Business.Name, f.Business.Description, f.Business.Logo,
                f.Business.Language.ToString(), true,
                f.Business.BusinessType != null ? f.Business.BusinessType.Key : null,
                f.Business.City, f.Business.RatingAverage, f.Business.RatingCount,
                f.Business.Follows.Count))
            .ToListAsync();

        return Ok(results);
    }

    // Public: a business's non-hidden reviews, newest first, plus its rating aggregate.
    [HttpGet("{slug}/reviews")]
    public async Task<IActionResult> GetReviews(string slug, [FromQuery] int page = 1, [FromQuery] int pageSize = 10)
    {
        page = Math.Clamp(page, 1, 100_000);
        pageSize = Math.Clamp(pageSize, 1, 50);

        // A sign-up with no storefront yet has no reviews page either: 200 vs 404 told its slug (QA run 9).
        var business = await db.Businesses.FirstOrDefaultAsync(b => b.Slug == slug && b.EmailVerified);
        if (business is null) return NotFound(new { error = "Not found" });

        var q = db.Reviews.Where(r => r.BusinessId == business.Id && !r.IsHidden);
        var total = await q.CountAsync();

        var rows = await q
            .OrderByDescending(r => r.CreatedAt)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(r => new
            {
                r.Id, r.Rating, r.Comment, r.CreatedAt, r.OwnerReply, r.OwnerRepliedAt,
                r.CustomerAccount.Name, r.CustomerAccount.FamilyName,
            })
            .ToListAsync();

        var items = rows.Select(r => new PublicReviewDto(
            r.Id, r.Rating, r.Comment, ReviewerName(r.Name, r.FamilyName), r.CreatedAt, r.OwnerReply, r.OwnerRepliedAt)).ToList();

        var paged = new PagedResult<PublicReviewDto>(items, page, pageSize, total, page * pageSize < total);
        return Ok(new PublicReviewListDto(new BusinessRatingDto(business.RatingCount, business.RatingAverage), paged));
    }

    // "Sarah M." -- first name plus family initial, never the full family name.
    internal static string ReviewerName(string name, string familyName)
    {
        var first = string.IsNullOrWhiteSpace(name) ? "Customer" : name.Trim();
        var initial = string.IsNullOrWhiteSpace(familyName) ? "" : $" {familyName.Trim()[0]}.";
        return first + initial;
    }

    [HttpPost("{slug}/follow")]
    [Authorize(Policy = "CustomerOnly")]
    public async Task<IActionResult> Follow(string slug)
    {
        // Not a sign-up that has no storefront yet (QA run 8).
        var business = await db.Businesses.FirstOrDefaultAsync(b => b.Slug == slug && b.EmailVerified);
        if (business is null) return NotFound(new { error = "Not found" });

        if (await db.IsBlockedAsync(business.Id, CustomerAccountId)) return StatusCode(403, new { error = "You can't follow this business" });
        await followService.EnsureFollowed(CustomerAccountId!, business.Id);
        return Ok(new { ok = true });
    }

    [HttpDelete("{slug}/follow")]
    [Authorize(Policy = "CustomerOnly")]
    public async Task<IActionResult> Unfollow(string slug)
    {
        var business = await db.Businesses.FirstOrDefaultAsync(b => b.Slug == slug);
        if (business is null) return NotFound(new { error = "Not found" });

        // A conditional delete, so two unfollows at once can't make the second a concurrency 500 (QA run 4).
        await db.Follows.Where(f => f.CustomerAccountId == CustomerAccountId && f.BusinessId == business.Id).ExecuteDeleteAsync();

        return Ok(new { ok = true });
    }
}
