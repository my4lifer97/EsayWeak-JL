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

// The photos and videos on a business's page in the app: anyone can see them, the owner adds and
// removes them.
[ApiController]
public class PostsController(AppDbContext db, IWebHostEnvironment env) : ControllerBase
{
    private string BusinessId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    [HttpGet("api/businesses/{slug}/posts")]
    public async Task<IActionResult> GetPublic(string slug)
    {
        var id = await db.Businesses.Where(b => b.Slug == slug && b.EmailVerified).Select(b => b.Id).FirstOrDefaultAsync();
        return id is null ? NotFound(new { error = "Not found" }) : Ok(await List(id));
    }

    private const int FeedPosts = 12;
    private static readonly TimeSpan FeedFor = TimeSpan.FromDays(60);
    public record FeedPostDto(string Id, bool IsVideo, string Url, string? CoverUrl, string? Caption, DateTime CreatedAt, string BusinessSlug, string BusinessName, string? Logo);

    // What is new from the businesses this customer follows.
    [HttpGet("api/customer/feed")]
    [Authorize(Policy = "CustomerOnly")]
    public async Task<IActionResult> Feed()
    {
        var accountId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        var since = DateTime.UtcNow - FeedFor;
        return Ok(await db.BusinessPosts
            .Where(p => p.CreatedAt > since && p.Business.EmailVerified && !p.Business.IsDisabled && p.Business.Follows.Any(f => f.CustomerAccountId == accountId))
            .OrderByDescending(p => p.CreatedAt).ThenBy(p => p.Id).Take(FeedPosts)
            .Select(p => new FeedPostDto(p.Id, p.IsVideo, p.Url, p.CoverUrl, p.Caption, p.CreatedAt, p.Business.Slug, p.Business.Name, p.Business.Logo))
            .ToListAsync());
    }

    [HttpGet("api/admin/posts")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> GetOwn() => Ok(await List(BusinessId));

    // At most PostMedia.MaxPosts, so there are no pages.
    private Task<List<PostDto>> List(string businessId) => db.BusinessPosts
        .Where(p => p.BusinessId == businessId)
        .OrderByDescending(p => p.PinnedAt != null).ThenByDescending(p => p.PinnedAt).ThenByDescending(p => p.CreatedAt).ThenBy(p => p.Id)
        .Select(p => new PostDto(p.Id, p.IsVideo, p.Url, p.CoverUrl, p.Caption, p.CreatedAt, p.PinnedAt != null))
        .ToListAsync();

    [HttpPost("api/admin/posts")]
    [Authorize(Policy = "BusinessOnly")]
    [RequestSizeLimit(PostMedia.MaxRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = PostMedia.MaxRequestBytes)]
    public async Task<IActionResult> Create(IFormFile? file, IFormFile? cover, [FromForm] string? caption)
    {
        if (caption is { Length: > PostMedia.MaxCaptionLength })
            return BadRequest(new { error = $"The text can be at most {PostMedia.MaxCaptionLength} characters" });
        if (file is null) return BadRequest(new { error = PostMedia.Error });

        var photo = await ImageUpload.ValidateAsync(file);
        var ext = photo ?? await PostMedia.VideoExtensionAsync(file);
        if (ext is null) return BadRequest(new { error = PostMedia.Error });
        var coverExt = photo is null ? await ImageUpload.ValidateAsync(cover) : null;

        var used = await db.BusinessPosts.Where(p => p.BusinessId == BusinessId)
            .GroupBy(p => 1).Select(g => new { Count = g.Count(), Bytes = g.Sum(p => p.SizeBytes) }).FirstOrDefaultAsync();
        var size = file.Length + (coverExt is null ? 0 : cover!.Length);
        if (used?.Count >= PostMedia.MaxPosts || (used?.Bytes ?? 0) + size > PostMedia.MaxBytesPerBusiness)
            return BadRequest(new { error = "Your page is full. Delete an old post first." });

        var post = new BusinessPost
        {
            BusinessId = BusinessId, IsVideo = photo is null, SizeBytes = size,
            Caption = TextClean.Note(caption),
            Url = await Save(file, ext),
            CoverUrl = coverExt is null ? null : await Save(cover!, coverExt),
        };
        db.BusinessPosts.Add(post);
        await db.SaveChangesAsync();
        this.SetActivityDetail(post.IsVideo ? "Shared a video on the business page" : "Shared a photo on the business page");
        return StatusCode(201, new PostDto(post.Id, post.IsVideo, post.Url, post.CoverUrl, post.Caption, post.CreatedAt));
    }

    [HttpPatch("api/admin/posts/{id}")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> Update(string id, [FromBody] UpdatePostRequest req)
    {
        if (req.Caption is { Length: > PostMedia.MaxCaptionLength })
            return BadRequest(new { error = $"The text can be at most {PostMedia.MaxCaptionLength} characters" });
        var post = await db.BusinessPosts.FirstOrDefaultAsync(p => p.Id == id && p.BusinessId == BusinessId);
        if (post is null) return NotFound(new { error = "Not found" });
        if (req.Caption is not null) post.Caption = TextClean.Note(req.Caption);
        if (req.Pinned is { } pin && pin != post.PinnedAt.HasValue)
        {
            if (pin && await db.BusinessPosts.CountAsync(p => p.BusinessId == BusinessId && p.PinnedAt != null) >= PostMedia.MaxPinned)
                return BadRequest(new { error = $"You can pin up to {PostMedia.MaxPinned} posts. Unpin one first." });
            post.PinnedAt = pin ? DateTime.UtcNow : null;
        }
        await db.SaveChangesAsync();
        this.SetActivityDetail("Changed a post on the business page");
        return Ok(new PostDto(post.Id, post.IsVideo, post.Url, post.CoverUrl, post.Caption, post.CreatedAt, post.PinnedAt.HasValue));
    }

    [HttpDelete("api/admin/posts/{id}")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> Delete(string id)
    {
        var post = await db.BusinessPosts.FirstOrDefaultAsync(p => p.Id == id && p.BusinessId == BusinessId);
        if (post is null) return NotFound(new { error = "Not found" });
        db.BusinessPosts.Remove(post);
        await db.SaveChangesAsync();
        foreach (var url in new[] { post.Url, post.CoverUrl })
            if (url is not null) System.IO.File.Delete(Path.Combine(Folder, Path.GetFileName(url)));
        this.SetActivityDetail("Deleted a post from the business page");
        return Ok(new { ok = true });
    }

    private string Folder => Path.Combine(env.ContentRootPath, "wwwroot", "uploads", "posts", BusinessId);

    private async Task<string> Save(IFormFile file, string ext)
    {
        Directory.CreateDirectory(Folder);
        var name = $"{Guid.NewGuid():N}{ext}";
        await using var stream = new FileStream(Path.Combine(Folder, name), FileMode.Create);
        await file.CopyToAsync(stream);
        return $"/api/uploads/posts/{BusinessId}/{name}";
    }
}
