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
public class PostsController(AppDbContext db, IWebHostEnvironment env, UploadScan scan) : ControllerBase
{
    private string BusinessId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    [HttpGet("api/businesses/{slug}/posts")]
    public async Task<IActionResult> GetPublic(string slug)
    {
        var id = await db.Businesses.Where(b => b.Slug == slug && b.EmailVerified).Select(b => b.Id).FirstOrDefaultAsync();
        if (id is null) return NotFound(new { error = "Not found" });
        var me = User.FindFirst("type")?.Value == "customer" ? User.FindFirstValue(ClaimTypes.NameIdentifier) : null;
        return Ok(await db.IsBlockedAsync(id, me) ? [] : await List(id, me));
    }

    private const int FeedPosts = 12;
    private static readonly TimeSpan FeedFor = TimeSpan.FromDays(60);
    public record FeedPostDto(string Id, bool IsVideo, string Url, string? CoverUrl, string? Caption, DateTime CreatedAt, string BusinessSlug, string BusinessName, string? Logo,
        int LikeCount = 0, bool Liked = false, int CommentCount = 0, bool CommentsOpen = true, List<string>? MoreUrls = null);

    // The posts of the businesses this customer follows, newest first. With `take` it goes on for as long as
    // there are posts: `before` is the time of the last one shown. Without it, only the few new ones (the older app).
    [HttpGet("api/customer/feed")]
    [Authorize(Policy = "CustomerOnly")]
    public async Task<IActionResult> Feed([FromQuery] int? take = null, [FromQuery] DateTime? before = null)
    {
        var accountId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        DateTime? since = take is null ? DateTime.UtcNow - FeedFor : null;
        var count = Math.Clamp(take ?? FeedPosts, 1, 30);
        return Ok(await db.BusinessPosts
            .Where(p => (since == null || p.CreatedAt > since) && (before == null || p.CreatedAt < before) && p.Business.EmailVerified && !p.Business.IsDisabled && p.Business.Follows.Any(f => f.CustomerAccountId == accountId)
                && !db.AppChatBlocks.Any(b => b.BusinessId == p.BusinessId && b.CustomerAccountId == accountId))
            .OrderByDescending(p => p.CreatedAt).ThenBy(p => p.Id).Take(count)
            .Select(p => new FeedPostDto(p.Id, p.IsVideo, p.Url, p.CoverUrl, p.Caption, p.CreatedAt, p.Business.Slug, p.Business.Name, p.Business.Logo,
                p.Likes.Count, p.Likes.Any(l => l.CustomerAccountId == accountId), p.CommentsOff || p.Business.CommentsOff ? 0 : p.Comments.Count, !p.CommentsOff && !p.Business.CommentsOff, p.MoreUrls))
            .ToListAsync());
    }

    [HttpGet("api/admin/posts")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> GetOwn() => Ok(await List(BusinessId, null, forOwner: true));

    // At most PostMedia.MaxPosts, so there are no pages.
    private Task<List<PostDto>> List(string businessId, string? accountId, bool forOwner = false) => db.BusinessPosts
        .Where(p => p.BusinessId == businessId)
        .OrderByDescending(p => p.PinnedAt != null).ThenByDescending(p => p.PinnedAt).ThenByDescending(p => p.CreatedAt).ThenBy(p => p.Id)
        .Select(p => new PostDto(p.Id, p.IsVideo, p.Url, p.CoverUrl, p.Caption, p.CreatedAt, p.PinnedAt != null,
            p.Likes.Count, accountId != null && p.Likes.Any(l => l.CustomerAccountId == accountId),
            !forOwner && (p.CommentsOff || p.Business.CommentsOff) ? 0 : p.Comments.Count, !p.CommentsOff && (forOwner || !p.Business.CommentsOff), p.MoreUrls))
        .ToListAsync();

    // `file` is the first photo or video, `more` the ones after it, photos and videos together (owner, 2027-01-01).
    // `cover` is a still of the first when that is a video; the others show their own first picture.
    [HttpPost("api/admin/posts")]
    [Authorize(Policy = "BusinessOnly")]
    [RequestSizeLimit(PostMedia.MaxRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = PostMedia.MaxRequestBytes)]
    public async Task<IActionResult> Create(IFormFile? file, IFormFile? cover, [FromForm] List<IFormFile>? more, [FromForm] string? caption, [FromForm] bool commentsOpen = true)
    {
        if (caption is { Length: > PostMedia.MaxCaptionLength })
            return BadRequest(new { error = $"The text can be at most {PostMedia.MaxCaptionLength} characters" });
        if (file is null) return BadRequest(new { error = PostMedia.Error });

        var photo = await ImageUpload.ValidateAsync(file);
        var ext = photo ?? await PostMedia.VideoExtensionAsync(file);
        if (ext is null) return BadRequest(new { error = PostMedia.Error });
        more ??= [];
        if (more.Count >= PostMedia.MaxFiles) return BadRequest(new { error = $"A post can have up to {PostMedia.MaxFiles} photos and videos" });
        if (file.Length + more.Sum(f => f.Length) > PostMedia.MaxPostBytes)
            return BadRequest(new { error = $"The files are too big together. A post can be up to {PostMedia.MaxPostBytes / 1024 / 1024}MB." });
        var moreExts = new List<string>();
        foreach (var f in more)
        {
            if ((await ImageUpload.ValidateAsync(f) ?? await PostMedia.VideoExtensionAsync(f)) is not { } e) return BadRequest(new { error = PostMedia.Error });
            moreExts.Add(e);
        }
        var coverExt = photo is null ? await ImageUpload.ValidateAsync(cover) : null;

        var used = await db.BusinessPosts.Where(p => p.BusinessId == BusinessId)
            .GroupBy(p => 1).Select(g => new { Count = g.Count(), Bytes = g.Sum(p => p.SizeBytes) }).FirstOrDefaultAsync();
        var size = file.Length + (coverExt is null ? 0 : cover!.Length) + more.Sum(f => f.Length);
        if (used?.Count >= PostMedia.MaxPosts || (used?.Bytes ?? 0) + size > PostMedia.MaxBytesPerBusiness)
            return BadRequest(new { error = "Your page is full. Delete an old post first." });
        var (clean, no) = await scan.TakeAsync($"business {BusinessId}", coverExt is null ? [file, .. more] : [file, cover!, .. more]);
        if (no is not null) return StatusCode(no.Status, new { error = no.Error });

        var post = new BusinessPost
        {
            BusinessId = BusinessId, IsVideo = photo is null, SizeBytes = clean.Sum(f => f.Length),
            Caption = TextClean.Note(caption), CommentsOff = !commentsOpen,
            Url = await Save(clean[0], ext),
            CoverUrl = coverExt is null ? null : await Save(clean[1], coverExt),
        };
        if (more.Count > 0)
        {
            post.MoreUrls = [];
            for (var i = 0; i < more.Count; i++) post.MoreUrls.Add(await Save(clean[clean.Count - more.Count + i], moreExts[i]));
        }
        db.BusinessPosts.Add(post);
        await db.SaveChangesAsync();
        this.SetActivityDetail(post.IsVideo ? "Shared a video on the business page" : "Shared a photo on the business page");
        return StatusCode(201, new PostDto(post.Id, post.IsVideo, post.Url, post.CoverUrl, post.Caption, post.CreatedAt, CommentsOpen: commentsOpen, MoreUrls: post.MoreUrls));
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
        if (req.CommentsOpen is { } open) post.CommentsOff = !open;
        if (req.Pinned is { } pin && pin != post.PinnedAt.HasValue)
        {
            if (pin && await db.BusinessPosts.CountAsync(p => p.BusinessId == BusinessId && p.PinnedAt != null) >= PostMedia.MaxPinned)
                return BadRequest(new { error = $"You can pin up to {PostMedia.MaxPinned} posts. Unpin one first." });
            post.PinnedAt = pin ? DateTime.UtcNow : null;
        }
        await db.SaveChangesAsync();
        this.SetActivityDetail("Changed a post on the business page");
        return Ok(new PostDto(post.Id, post.IsVideo, post.Url, post.CoverUrl, post.Caption, post.CreatedAt, post.PinnedAt.HasValue, CommentsOpen: !post.CommentsOff, MoreUrls: post.MoreUrls));
    }

    [HttpDelete("api/admin/posts/{id}")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> Delete(string id)
    {
        var post = await db.BusinessPosts.FirstOrDefaultAsync(p => p.Id == id && p.BusinessId == BusinessId);
        if (post is null) return NotFound(new { error = "Not found" });
        db.BusinessPosts.Remove(post);
        await db.SaveChangesAsync();
        foreach (var url in new[] { post.Url, post.CoverUrl }.Concat(post.MoreUrls ?? []))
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
