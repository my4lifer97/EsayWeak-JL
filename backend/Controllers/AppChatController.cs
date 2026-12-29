using System.Security.Claims;
using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

public record SendAppChatRequest(string? Text);
public record AnswerTalkRequest(bool Approve);
public record FinishTalkRequest(bool SendServiceList);

// The customer's side of the app's direct chat with a business owner (AppChatService).
[ApiController]
[Route("api/customer/chats")]
[Authorize(Policy = "CustomerOnly")]
public class CustomerAppChatController(AppDbContext db, AppChatService chat) : ControllerBase
{
    private string AccountId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    public record ConversationDto(string BusinessSlug, string BusinessName, string? Logo, string LastText, bool LastFromOwner, bool LastHasFile, DateTime LastAt, int Unread, string Talk);

    [HttpGet]
    public async Task<IActionResult> List()
    {
        await SeenAsync();
        var groups = await AppChatService.InChat(db.AppChatMessages.Where(m => m.CustomerAccountId == AccountId))
            .GroupBy(m => m.BusinessId)
            .Select(g => new { BusinessId = g.Key, LastAt = g.Max(m => m.CreatedAt), Unread = g.Count(m => m.FromOwner && !m.IsRead) })
            .ToListAsync();
        var ids = groups.Select(g => g.BusinessId).ToList();
        var businesses = await db.Businesses.Where(b => ids.Contains(b.Id))
            .Select(b => new { b.Id, b.Slug, b.Name, b.Logo }).ToDictionaryAsync(b => b.Id);
        var lastBy = (await chat.LastAsync(AppChatService.InChat(db.AppChatMessages.Where(m => m.CustomerAccountId == AccountId)), forOwner: false, AppChatNotices.Language(Request)))
            .ToDictionary(m => m.BusinessId);
        var talks = (await db.AppChatTalks.AsNoTracking().Where(t => t.CustomerAccountId == AccountId).ToListAsync())
            .ToDictionary(t => t.BusinessId, AppChatService.TalkState);
        string Talk(string id) => talks.GetValueOrDefault(id, "none");
        return Ok(groups.OrderBy(g => AppChatService.TalkOrder(Talk(g.BusinessId))).ThenByDescending(g => g.LastAt).Select(g => new ConversationDto(
            businesses[g.BusinessId].Slug, businesses[g.BusinessId].Name, businesses[g.BusinessId].Logo,
            lastBy[g.BusinessId].Text, lastBy[g.BusinessId].FromOwner, lastBy[g.BusinessId].HasFile, g.LastAt, g.Unread, Talk(g.BusinessId))));
    }

    [HttpGet("unread-count")]
    public async Task<IActionResult> UnreadCount()
    {
        await SeenAsync();
        var count = await db.AppChatMessages.CountAsync(m => m.CustomerAccountId == AccountId && m.FromOwner && !m.IsRead);
        // notices: how many of them are about bookings, which the app counts on Notifications and not on Chats.
        return Ok(new { count, notices = await chat.CountNewNoticesAsync(null, AccountId) });
    }

    // What happened to this customer's bookings, at every business.
    [HttpGet("/api/customer/notifications")]
    public async Task<IActionResult> Notifications()
    {
        await SeenAsync();
        return Ok(await chat.NoticesAsync(null, AccountId, AppChatNotices.Language(Request)));
    }

    [HttpPost("/api/customer/notifications/read")]
    [SkipActivityLog]
    public async Task<IActionResult> MarkNotificationsRead()
    {
        await chat.MarkNoticesReadAsync(null, AccountId);
        return Ok(new { ok = true });
    }

    // Only the app loads chats, so this customer uses it (CustomerAccount.AppSeenAt). Once a day.
    private Task SeenAsync()
    {
        var now = DateTime.UtcNow;
        var dayAgo = now.AddDays(-1);
        return db.CustomerAccounts.Where(a => a.Id == AccountId && (a.AppSeenAt == null || a.AppSeenAt < dayAgo))
            .ExecuteUpdateAsync(u => u.SetProperty(a => a.AppSeenAt, now));
    }

    // An empty page for a business the customer hasn't written to yet: that is how a chat starts.
    [HttpGet("{slug}/messages")]
    public async Task<IActionResult> Messages(string slug, [FromQuery] string? before = null)
    {
        await SeenAsync();
        if (await BusinessIdAsync(slug) is not { } businessId) return NotFound(new { error = "Not found" });
        return await chat.GetPageAsync(businessId, AccountId, before, forOwner: false, AppChatNotices.Language(Request)) is { } page ? Ok(page) : NotFound(new { error = "Not found" });
    }

    [HttpPost("{slug}/messages")]
    public async Task<IActionResult> Send(string slug, [FromBody] SendAppChatRequest req) => await SendCore(slug, req.Text, null);

    [HttpPost("{slug}/attachment")]
    [RequestSizeLimit(ChatFiles.MaxRequestBodyBytes)]
    public async Task<IActionResult> SendAttachment(string slug, [FromForm] string? caption, IFormFile? file) =>
        file is null ? BadRequest(new { error = ChatFiles.Error }) : await SendCore(slug, caption, file);

    // Ask to talk; the chat opens when the owner approves.
    [HttpPost("{slug}/talk")]
    public async Task<IActionResult> Ask(string slug) =>
        await BusinessIdAsync(slug) is not { } businessId ? NotFound(new { error = "Not found" }) : this.Done(await chat.AskAsync(businessId, AccountId));

    // Takes the request back, or ends the open chat.
    [HttpPost("{slug}/talk/end")]
    public async Task<IActionResult> EndTalk(string slug) =>
        await BusinessIdAsync(slug) is not { } businessId ? NotFound(new { error = "Not found" }) : this.Done(await chat.EndAsync(businessId, AccountId, byOwner: false));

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

    // A short-lived address for a document, opened outside the app (AppChatFilesController).
    [HttpGet("attachments/{id}/link")]
    public async Task<IActionResult> AttachmentLink(string id, [FromServices] AppChatFileLinks links) =>
        await chat.FindAttachmentAsync(id, null, AccountId) is null ? NotFound(new { error = "Not found" }) : Ok(new { path = links.Path(id) });

    private async Task<IActionResult> SendCore(string slug, string? text, IFormFile? file)
    {
        if (await BusinessIdAsync(slug) is not { } businessId) return NotFound(new { error = "Not found" });
        return this.Done(await chat.SendAsync(businessId, AccountId, fromOwner: false, text, file));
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
    public record ConversationDto(string AccountId, string Name, string Phone, string? CustomerId, string LastText, bool LastFromOwner, bool LastHasFile, DateTime LastAt, int Unread, string Talk);
    public record CustomerInfoDto(string AccountId, string Name, string Phone, string? CustomerId);

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] string? q = null)
    {
        await SeenAsync();
        var groups = await AppChatService.InChat(db.AppChatMessages.Where(m => m.BusinessId == BusinessId))
            .GroupBy(m => m.CustomerAccountId)
            .Select(g => new { AccountId = g.Key, LastAt = g.Max(m => m.CreatedAt), Unread = g.Count(m => !m.FromOwner && !m.IsRead) })
            .ToListAsync();
        var people = await PeopleAsync(groups.Select(g => g.AccountId).ToList());
        var lastBy = (await chat.LastAsync(AppChatService.InChat(db.AppChatMessages.Where(m => m.BusinessId == BusinessId)), forOwner: true, AppChatNotices.Language(Request)))
            .ToDictionary(m => m.CustomerAccountId);
        var talks = (await db.AppChatTalks.AsNoTracking().Where(t => t.BusinessId == BusinessId).ToListAsync())
            .ToDictionary(t => t.CustomerAccountId, AppChatService.TalkState);
        string Talk(string id) => talks.GetValueOrDefault(id, "none");
        var search = q?.Trim() ?? "";
        return Ok(groups.OrderBy(g => AppChatService.TalkOrder(Talk(g.AccountId))).ThenByDescending(g => g.LastAt)
            .Select(g => (g, p: people[g.AccountId], l: lastBy[g.AccountId]))
            .Where(x => search.Length == 0 || x.p.Name.Contains(search, StringComparison.OrdinalIgnoreCase) || x.p.Phone.Contains(search))
            .Take(200)
            .Select(x => new ConversationDto(x.g.AccountId, x.p.Name, x.p.Phone, x.p.CustomerId,
                x.l.Text, x.l.FromOwner, x.l.HasFile, x.g.LastAt, x.g.Unread, Talk(x.g.AccountId))));
    }

    [HttpGet("unread-count")]
    public async Task<IActionResult> UnreadCount()
    {
        await SeenAsync();
        var count = await db.AppChatMessages.CountAsync(m => m.BusinessId == BusinessId && !m.FromOwner && !m.IsRead);
        return Ok(new { count, notices = await chat.CountNewNoticesAsync(BusinessId, null) });
    }

    // What customers did: booked, moved, cancelled, said they are coming.
    [HttpGet("/api/admin/app-notifications")]
    public async Task<IActionResult> Notifications()
    {
        await SeenAsync();
        return Ok(await chat.NoticesAsync(BusinessId, null, AppChatNotices.Language(Request)));
    }

    [HttpPost("/api/admin/app-notifications/read")]
    [SkipActivityLog]
    public async Task<IActionResult> MarkNotificationsRead()
    {
        await chat.MarkNoticesReadAsync(BusinessId, null);
        return Ok(new { ok = true });
    }

    // As on the customer's side: this owner uses the app (Business.AppSeenAt).
    private Task SeenAsync()
    {
        var now = DateTime.UtcNow;
        var dayAgo = now.AddDays(-1);
        return db.Businesses.Where(b => b.Id == BusinessId && (b.AppSeenAt == null || b.AppSeenAt < dayAgo))
            .ExecuteUpdateAsync(u => u.SetProperty(b => b.AppSeenAt, now));
    }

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
        await SeenAsync();
        if (!await MayChatAsync(accountId)) return NotFound(new { error = "Not found" });
        if (await chat.GetPageAsync(BusinessId, accountId, before, forOwner: true, AppChatNotices.Language(Request)) is not { } page) return NotFound(new { error = "Not found" });
        return Ok(new { customer = (await PeopleAsync([accountId]))[accountId], page.Messages, page.HasOlder, page.Talk });
    }

    [HttpPost("{accountId}/messages")]
    public async Task<IActionResult> Send(string accountId, [FromBody] SendAppChatRequest req) => await SendCore(accountId, req.Text, null);

    [HttpPost("{accountId}/attachment")]
    [RequestSizeLimit(ChatFiles.MaxRequestBodyBytes)]
    public async Task<IActionResult> SendAttachment(string accountId, [FromForm] string? caption, IFormFile? file) =>
        file is null ? BadRequest(new { error = ChatFiles.Error }) : await SendCore(accountId, caption, file);

    // The answer to a customer who asked to talk.
    [HttpPost("{accountId}/talk")]
    public async Task<IActionResult> AnswerTalk(string accountId, [FromBody] AnswerTalkRequest req) =>
        this.Done(await chat.AnswerAsync(BusinessId, accountId, req.Approve));

    [HttpPost("{accountId}/finish")]
    public async Task<IActionResult> Finish(string accountId, [FromBody] FinishTalkRequest req) =>
        this.Done(await chat.EndAsync(BusinessId, accountId, byOwner: true, req.SendServiceList));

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

    [HttpGet("attachments/{id}/link")]
    public async Task<IActionResult> AttachmentLink(string id, [FromServices] AppChatFileLinks links) =>
        await chat.FindAttachmentAsync(id, BusinessId, null) is null ? NotFound(new { error = "Not found" }) : Ok(new { path = links.Path(id) });

    private async Task<IActionResult> SendCore(string accountId, string? text, IFormFile? file)
    {
        if (!await MayChatAsync(accountId)) return NotFound(new { error = "Not found" });
        return this.Done(await chat.SendAsync(BusinessId, accountId, fromOwner: true, text, file));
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

// The app can't save a file itself, so it opens this address in the phone's browser, which has no
// sign-in to send. The address carries the file's id sealed for a few minutes instead.
[ApiController]
[Route("api/chat-files")]
public class AppChatFilesController(AppDbContext db, AppChatFileLinks links) : ControllerBase
{
    [HttpGet("{key}")]
    public async Task<IActionResult> Open(string key) =>
        AppChatFiles.Result(this, links.AttachmentId(key) is { } id ? await db.ChatAttachments.FindAsync(id) : null);
}

internal static class AppChatResults
{
    public static IActionResult Done(this ControllerBase c, (int Status, string Error)? failed) =>
        failed is { } f ? c.StatusCode(f.Status, new { error = f.Error }) : c.Ok(new { ok = true });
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
