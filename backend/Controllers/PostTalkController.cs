using System.Security.Claims;
using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

// Likes and comments under a business's posts. The owner opens or closes comments for all posts
// (Business.CommentsOff) and for each one (BusinessPost.CommentsOff). Closed: customers see none and
// write none, and what was written comes back when they are opened again.
[ApiController]
public class PostTalkController(AppDbContext db, PushService push) : ControllerBase
{
    public const int MaxLength = 500, PerHour = 20, Page = 30;

    private string Me => User.FindFirstValue(ClaimTypes.NameIdentifier)!;
    private string? CustomerId => User.FindFirst("type")?.Value == "customer" ? Me : null;

    // AccountId and Blocked are for the owner only, to block the one who wrote it.
    public record CommentDto(string Id, string Name, bool FromBusiness, string Text, DateTime CreatedAt, bool Mine, string? AccountId = null, bool Blocked = false);
    public record CommentsDto(bool Open, List<CommentDto> Items, bool HasMore);
    public record LikeRequest(bool Liked);
    public record CommentRequest(string? Text);

    private IQueryable<BusinessPost> Shown(string id) => db.BusinessPosts.Where(p => p.Id == id && p.Business.EmailVerified && !p.Business.IsDisabled);

    [HttpPost("api/customer/posts/{id}/like")]
    [Authorize(Policy = "CustomerOnly")]
    [SkipActivityLog]
    public async Task<IActionResult> Like(string id, [FromBody] LikeRequest req)
    {
        var businessId = await Shown(id).Select(p => p.BusinessId).FirstOrDefaultAsync();
        if (businessId is null) return NotFound(new { error = "Not found" });
        if (req.Liked && await db.IsBlockedAsync(businessId, Me)) return Conflict(new { error = "You can't like this post" });
        var mine = db.PostLikes.Where(l => l.PostId == id && l.CustomerAccountId == Me);
        if (!req.Liked) await mine.ExecuteDeleteAsync();
        else if (!await mine.AnyAsync())
        {
            db.PostLikes.Add(new PostLike { PostId = id, CustomerAccountId = Me });
            try { await db.SaveChangesAsync(); }
            // Tapped twice at the same moment: the other one is in.
            catch (DbUpdateException) { db.ChangeTracker.Clear(); }
        }
        return Ok(new { liked = req.Liked, likeCount = await db.PostLikes.CountAsync(l => l.PostId == id) });
    }

    [HttpGet("api/posts/{id}/comments")]
    public async Task<IActionResult> Comments(string id, [FromQuery] DateTime? before = null)
    {
        var post = await Shown(id).Select(p => new { Open = !p.CommentsOff && !p.Business.CommentsOff, p.Business.Name, p.BusinessId }).FirstOrDefaultAsync();
        if (post is null) return NotFound(new { error = "Not found" });
        return Ok(post.Open && !await db.IsBlockedAsync(post.BusinessId, CustomerId) ? await List(id, post.Name, true, before, CustomerId) : new CommentsDto(false, [], false));
    }

    [HttpPost("api/customer/posts/{id}/comments")]
    [Authorize(Policy = "CustomerOnly")]
    public async Task<IActionResult> Write(string id, [FromBody] CommentRequest req)
    {
        var post = await Shown(id).Select(p => new { Open = !p.CommentsOff && !p.Business.CommentsOff, p.BusinessId }).FirstOrDefaultAsync();
        if (post is null) return NotFound(new { error = "Not found" });
        // Someone the owner blocked is told the same as when comments are closed.
        if (!post.Open || await db.IsBlockedAsync(post.BusinessId, Me))
            return Conflict(new { error = "You can't comment on this post" });
        var hourAgo = DateTime.UtcNow.AddHours(-1);
        if (await db.PostComments.CountAsync(c => c.CustomerAccountId == Me && c.CreatedAt > hourAgo) >= PerHour)
            return StatusCode(StatusCodes.Status429TooManyRequests, new { error = "Too many comments. Please try again later." });
        var answer = await Save(id, req.Text, Me);
        if (push.Enabled && answer is ObjectResult { StatusCode: 201 })
        {
            var from = await db.CustomerAccounts.Where(a => a.Id == Me).Select(a => new { a.Name, a.FamilyName }).FirstAsync();
            var (name, text) = (ActivityDetailExtensions.FullName(from.Name, from.FamilyName), TextCut.Cut(TextClean.Note(req.Text) ?? "", 180));
            push.ToOwner(post.BusinessId, new(lang => I18nService.T(lang, "push.comment.title"), _ => $"{name}: {text}", AppChatService.CommentUrl(id)));
        }
        return answer;
    }

    [HttpDelete("api/customer/comments/{id}")]
    [Authorize(Policy = "CustomerOnly")]
    public async Task<IActionResult> DeleteOwn(string id) =>
        await db.PostComments.Where(c => c.Id == id && c.CustomerAccountId == Me).ExecuteDeleteAsync() > 0 ? Ok(new { ok = true }) : NotFound(new { error = "Not found" });

    // The owner sees what is there also while comments are closed.
    [HttpGet("api/admin/posts/{id}/comments")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> OwnerComments(string id, [FromQuery] DateTime? before = null)
    {
        var post = await Own(id).Select(p => new { Open = !p.CommentsOff && !p.Business.CommentsOff, p.Business.Name }).FirstOrDefaultAsync();
        return post is null ? NotFound(new { error = "Not found" }) : Ok(await List(id, post.Name, post.Open, before, null, forOwner: true));
    }

    [HttpPost("api/admin/posts/{id}/comments")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> Answer(string id, [FromBody] CommentRequest req)
    {
        var post = await Own(id).Select(p => new { Open = !p.CommentsOff && !p.Business.CommentsOff }).FirstOrDefaultAsync();
        if (post is null) return NotFound(new { error = "Not found" });
        return post.Open ? await Save(id, req.Text, null) : Conflict(new { error = "You can't comment on this post" });
    }

    [HttpDelete("api/admin/comments/{id}")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> Delete(string id)
    {
        if (await db.PostComments.Where(c => c.Id == id && c.Post.BusinessId == Me).ExecuteDeleteAsync() == 0) return NotFound(new { error = "Not found" });
        this.SetActivityDetail("Deleted a comment from a post");
        return Ok(new { ok = true });
    }

    private IQueryable<BusinessPost> Own(string id) => db.BusinessPosts.Where(p => p.Id == id && p.BusinessId == Me);

    // Newest first, a page at a time: `before` is the time of the last one shown.
    private async Task<CommentsDto> List(string postId, string business, bool open, DateTime? before, string? me, bool forOwner = false)
    {
        var rows = await db.PostComments.Where(c => c.PostId == postId && (before == null || c.CreatedAt < before))
            .OrderByDescending(c => c.CreatedAt).ThenBy(c => c.Id).Take(Page + 1)
            .Select(c => new { c.Id, c.CustomerAccountId, c.Text, c.CreatedAt, c.CustomerAccount!.Name, c.CustomerAccount.FamilyName }).ToListAsync();
        var blocked = forOwner ? (await db.AppChatBlocks.Where(b => b.BusinessId == Me).Select(b => b.CustomerAccountId).ToListAsync()).ToHashSet() : [];
        return new CommentsDto(open, rows.Take(Page).Select(c => new CommentDto(c.Id,
            c.CustomerAccountId is null ? business : BusinessesController.ReviewerName(c.Name, c.FamilyName),
            c.CustomerAccountId is null, c.Text, c.CreatedAt,
            forOwner ? c.CustomerAccountId is null : me is not null && c.CustomerAccountId == me,
            forOwner ? c.CustomerAccountId : null, c.CustomerAccountId is not null && blocked.Contains(c.CustomerAccountId))).ToList(), rows.Count > Page);
    }

    private async Task<IActionResult> Save(string postId, string? written, string? accountId)
    {
        var text = TextClean.Note(written);
        if (text is null) return BadRequest(new { error = "Write a comment first" });
        if (text.Length > MaxLength) return BadRequest(new { error = $"A comment can be at most {MaxLength} characters" });
        var comment = new PostComment { PostId = postId, CustomerAccountId = accountId, Text = text };
        db.PostComments.Add(comment);
        await db.SaveChangesAsync();
        this.SetActivityDetail("Commented on a post");
        return StatusCode(201, new { comment.Id });
    }
}
