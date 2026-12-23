using System.Security.Claims;
using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

public record SendAppChatRequest(string? Text);

// The customer's side of the app's direct chat with a business owner (AppChatService).
[ApiController]
[Route("api/customer/chats")]
[Authorize(Policy = "CustomerOnly")]
public class CustomerAppChatController(AppDbContext db, AppChatService chat) : ControllerBase
{
    private string AccountId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    public record ConversationDto(string BusinessSlug, string BusinessName, string? Logo, string LastText, bool LastFromOwner, bool LastHasFile, DateTime LastAt, int Unread);

    [HttpGet]
    public async Task<IActionResult> List()
    {
        var groups = await db.AppChatMessages.Where(m => m.CustomerAccountId == AccountId)
            .GroupBy(m => m.BusinessId)
            .Select(g => new { BusinessId = g.Key, LastAt = g.Max(m => m.CreatedAt), Unread = g.Count(m => m.FromOwner && !m.IsRead) })
            .ToListAsync();
        var ids = groups.Select(g => g.BusinessId).ToList();
        var businesses = await db.Businesses.Where(b => ids.Contains(b.Id))
            .Select(b => new { b.Id, b.Slug, b.Name, b.Logo }).ToDictionaryAsync(b => b.Id);
        var last = await db.AppChatMessages.Where(m => m.CustomerAccountId == AccountId)
            .GroupBy(m => m.BusinessId)
            .Select(g => g.OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id)
                .Select(m => new { m.BusinessId, m.Text, m.FromOwner, m.AttachmentId }).First())
            .ToListAsync();
        var lastBy = last.ToDictionary(m => m.BusinessId);
        return Ok(groups.OrderByDescending(g => g.LastAt).Select(g => new ConversationDto(
            businesses[g.BusinessId].Slug, businesses[g.BusinessId].Name, businesses[g.BusinessId].Logo,
            TextCut.Cut(lastBy[g.BusinessId].Text, 200), lastBy[g.BusinessId].FromOwner, lastBy[g.BusinessId].AttachmentId != null, g.LastAt, g.Unread)));
    }

    [HttpGet("unread-count")]
    public async Task<IActionResult> UnreadCount() =>
        Ok(new { count = await db.AppChatMessages.CountAsync(m => m.CustomerAccountId == AccountId && m.FromOwner && !m.IsRead) });

    // An empty page for a business the customer hasn't written to yet: that is how a chat starts.
    [HttpGet("{slug}/messages")]
    public async Task<IActionResult> Messages(string slug, [FromQuery] string? before = null)
    {
        if (await BusinessIdAsync(slug) is not { } businessId) return NotFound(new { error = "Not found" });
        return await chat.GetPageAsync(businessId, AccountId, before) is { } page ? Ok(page) : NotFound(new { error = "Not found" });
    }

    [HttpPost("{slug}/messages")]
    public async Task<IActionResult> Send(string slug, [FromBody] SendAppChatRequest req) => await SendCore(slug, req.Text, null);

    [HttpPost("{slug}/attachment")]
    [RequestSizeLimit(ChatFiles.MaxRequestBodyBytes)]
    public async Task<IActionResult> SendAttachment(string slug, [FromForm] string? caption, IFormFile? file) =>
        file is null ? BadRequest(new { error = ChatFiles.Error }) : await SendCore(slug, caption, file);

    [HttpPost("{slug}/read")]
    [SkipActivityLog]
    public async Task<IActionResult> MarkRead(string slug)
    {
        if (await BusinessIdAsync(slug) is not { } businessId) return NotFound(new { error = "Not found" });
        await chat.MarkReadAsync(businessId, AccountId, byOwner: false);
        return Ok(new { ok = true });
    }

    [HttpGet("attachments/{id}")]
    public async Task<IActionResult> Attachment(string id) =>
        AppChatFiles.Result(this, await chat.FindAttachmentAsync(id, null, AccountId));

    private async Task<IActionResult> SendCore(string slug, string? text, IFormFile? file)
    {
        if (await BusinessIdAsync(slug) is not { } businessId) return NotFound(new { error = "Not found" });
        return await chat.SendAsync(businessId, AccountId, fromOwner: false, text, file) is { } failed
            ? StatusCode(failed.Status, new { error = failed.Error })
            : Ok(new { ok = true });
    }

    // A disabled business has no owner who could answer.
    private Task<string?> BusinessIdAsync(string slug) =>
        db.Businesses.Where(b => b.Slug == slug && !b.IsDisabled).Select(b => (string?)b.Id).FirstOrDefaultAsync();
}

// The owner's side. A conversation is named by the customer's account id.
[ApiController]
[Route("api/admin/app-chats")]
[Authorize(Policy = "BusinessOnly")]
public class OwnerAppChatController(AppDbContext db, AppChatService chat) : ControllerBase
{
    private string BusinessId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    // CustomerId: the business's own Customer row, if the customer has booked here.
    public record ConversationDto(string AccountId, string Name, string Phone, string? CustomerId, string LastText, bool LastFromOwner, bool LastHasFile, DateTime LastAt, int Unread);
    public record CustomerInfoDto(string AccountId, string Name, string Phone, string? CustomerId);

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] string? q = null)
    {
        var groups = await db.AppChatMessages.Where(m => m.BusinessId == BusinessId)
            .GroupBy(m => m.CustomerAccountId)
            .Select(g => new { AccountId = g.Key, LastAt = g.Max(m => m.CreatedAt), Unread = g.Count(m => !m.FromOwner && !m.IsRead) })
            .ToListAsync();
        var people = await PeopleAsync(groups.Select(g => g.AccountId).ToList());
        var last = await db.AppChatMessages.Where(m => m.BusinessId == BusinessId)
            .GroupBy(m => m.CustomerAccountId)
            .Select(g => g.OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id)
                .Select(m => new { m.CustomerAccountId, m.Text, m.FromOwner, m.AttachmentId }).First())
            .ToListAsync();
        var lastBy = last.ToDictionary(m => m.CustomerAccountId);
        var search = q?.Trim() ?? "";
        return Ok(groups.OrderByDescending(g => g.LastAt)
            .Select(g => (g, p: people[g.AccountId], l: lastBy[g.AccountId]))
            .Where(x => search.Length == 0 || x.p.Name.Contains(search, StringComparison.OrdinalIgnoreCase) || x.p.Phone.Contains(search))
            .Take(200)
            .Select(x => new ConversationDto(x.g.AccountId, x.p.Name, x.p.Phone, x.p.CustomerId,
                TextCut.Cut(x.l.Text, 200), x.l.FromOwner, x.l.AttachmentId != null, x.g.LastAt, x.g.Unread)));
    }

    [HttpGet("unread-count")]
    public async Task<IActionResult> UnreadCount() =>
        Ok(new { count = await db.AppChatMessages.CountAsync(m => m.BusinessId == BusinessId && !m.FromOwner && !m.IsRead) });

    // Whom the chat of an appointment is with: null when that customer has no app account.
    [HttpGet("for-customer/{customerId}")]
    public async Task<IActionResult> ForCustomer(string customerId) =>
        Ok(new
        {
            accountId = await db.Customers.Where(c => c.Id == customerId && c.BusinessId == BusinessId)
                .Select(c => c.CustomerAccountId).FirstOrDefaultAsync(),
        });

    [HttpGet("{accountId}/messages")]
    public async Task<IActionResult> Messages(string accountId, [FromQuery] string? before = null)
    {
        if (!await MayChatAsync(accountId)) return NotFound(new { error = "Not found" });
        if (await chat.GetPageAsync(BusinessId, accountId, before) is not { } page) return NotFound(new { error = "Not found" });
        return Ok(new { customer = (await PeopleAsync([accountId]))[accountId], page.Messages, page.HasOlder });
    }

    [HttpPost("{accountId}/messages")]
    public async Task<IActionResult> Send(string accountId, [FromBody] SendAppChatRequest req) => await SendCore(accountId, req.Text, null);

    [HttpPost("{accountId}/attachment")]
    [RequestSizeLimit(ChatFiles.MaxRequestBodyBytes)]
    public async Task<IActionResult> SendAttachment(string accountId, [FromForm] string? caption, IFormFile? file) =>
        file is null ? BadRequest(new { error = ChatFiles.Error }) : await SendCore(accountId, caption, file);

    [HttpPost("{accountId}/read")]
    [SkipActivityLog]
    public async Task<IActionResult> MarkRead(string accountId)
    {
        await chat.MarkReadAsync(BusinessId, accountId, byOwner: true);
        return Ok(new { ok = true });
    }

    [HttpGet("attachments/{id}")]
    public async Task<IActionResult> Attachment(string id) =>
        AppChatFiles.Result(this, await chat.FindAttachmentAsync(id, BusinessId, null));

    private async Task<IActionResult> SendCore(string accountId, string? text, IFormFile? file)
    {
        if (!await MayChatAsync(accountId)) return NotFound(new { error = "Not found" });
        return await chat.SendAsync(BusinessId, accountId, fromOwner: true, text, file) is { } failed
            ? StatusCode(failed.Status, new { error = failed.Error })
            : Ok(new { ok = true });
    }

    // Only someone who wrote to this business or booked here, never any account by its id.
    private async Task<bool> MayChatAsync(string accountId) =>
        await chat.Conversation(BusinessId, accountId).AnyAsync()
        || await db.Customers.AnyAsync(c => c.BusinessId == BusinessId && c.CustomerAccountId == accountId);

    // The business's own name for the customer when it has one, else the account's.
    private async Task<Dictionary<string, CustomerInfoDto>> PeopleAsync(List<string> accountIds)
    {
        var accounts = await db.CustomerAccounts.Where(a => accountIds.Contains(a.Id))
            .Select(a => new { a.Id, a.Name, a.FamilyName, a.Phone }).ToListAsync();
        var rows = (await db.Customers.Where(c => c.BusinessId == BusinessId && c.CustomerAccountId != null && accountIds.Contains(c.CustomerAccountId))
                .Select(c => new { c.Id, c.CustomerAccountId, c.Name, c.FamilyName }).ToListAsync())
            .GroupBy(c => c.CustomerAccountId!).ToDictionary(g => g.Key, g => g.First());
        return accounts.ToDictionary(a => a.Id, a => rows.TryGetValue(a.Id, out var row)
            ? new CustomerInfoDto(a.Id, ActivityDetailExtensions.FullName(row.Name, row.FamilyName), a.Phone, row.Id)
            : new CustomerInfoDto(a.Id, ActivityDetailExtensions.FullName(a.Name, a.FamilyName), a.Phone, null));
    }
}

internal static class AppChatFiles
{
    // nosniff: only ever the type checked on upload, never guessed into a page.
    public static IActionResult Result(ControllerBase c, Models.ChatAttachment? attachment)
    {
        if (attachment is null) return c.NotFound(new { error = "Not found" });
        c.Response.Headers["X-Content-Type-Options"] = "nosniff";
        return c.File(attachment.Data, attachment.ContentType, attachment.FileName);
    }
}
