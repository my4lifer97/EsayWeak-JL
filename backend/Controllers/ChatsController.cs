using BarberSaas.Api.Data;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace BarberSaas.Api.Controllers;

// The ready messages of the owner's chats: texts built from the business's own data and the ones
// the owner saved. The chats themselves are AppChatController's.
[ApiController]
[Route("api/admin/chats")]
[Authorize(Policy = "BusinessOnly")]
public class ChatsController(AppDbContext db, ChatTemplates templates) : ControllerBase
{
    private string BusinessId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    public record QuickReplyDto(string Id, string Title, string Text);
    public record SaveQuickReplyRequest(string Title, string Text);

    private const int MaxQuickReplies = 100;
    private const int MaxQuickReplyTitleChars = 100;

    // A "From the system" ready message (ChatTemplates.Kinds) for this chat, in the customer's
    // language: the one we last wrote to them in, else the business's. Text only -- the page puts it in
    // the message box, and the owner sends it like any other message.
    [HttpGet("system-message")]
    public async Task<IActionResult> GetSystemMessage([FromQuery] string phone, [FromQuery] string kind,
        [FromQuery] string? date, [FromQuery] string? itemId)
    {
        var customerPhone = PhoneNormalizer.Normalize(phone ?? "");
        // A conversation in the app, or a customer with an account who booked here: they may ask to
        // talk before there is any message (AppChatService).
        if (!await db.AppChatMessages.AnyAsync(m => m.BusinessId == BusinessId && m.CustomerAccount.Phone == customerPhone)
            && !await db.Customers.AnyAsync(c => c.BusinessId == BusinessId && c.CustomerAccountId != null && c.Phone == customerPhone))
            return NotFound(new { error = "Not found" });
        var business = (await db.Businesses.FindAsync(BusinessId))!;
        var lang = await db.CustomerAccounts.Where(a => a.Phone == customerPhone).Select(a => a.LastMessageLanguage).FirstOrDefaultAsync()
            ?? business.Language.ToString();

        var result = await templates.BuildAsync(business, customerPhone, lang, kind ?? "", date, itemId);
        return result.Error is null ? Ok(new { text = result.Text }) : BadRequest(new { error = result.Error });
    }

    [HttpGet("quick-replies")]
    public async Task<IActionResult> GetQuickReplies() =>
        Ok(await db.QuickReplies.Where(q => q.BusinessId == BusinessId).OrderBy(q => q.CreatedAt)
            .Select(q => new QuickReplyDto(q.Id, q.Title, q.Text)).ToListAsync());

    [HttpPost("quick-replies")]
    public async Task<IActionResult> CreateQuickReply([FromBody] SaveQuickReplyRequest req)
    {
        if (QuickReplyError(req) is { } error) return BadRequest(new { error });
        if (await db.QuickReplies.CountAsync(q => q.BusinessId == BusinessId) >= MaxQuickReplies)
            return BadRequest(new { error = "You can save up to 100 ready messages" });
        var reply = new QuickReply { BusinessId = BusinessId, Title = TextClean.Name(req.Title), Text = req.Text.Trim() };
        db.QuickReplies.Add(reply);
        await db.SaveChangesAsync();
        // Counted again after the insert: two requests at once both passed the check above and
        // went past the limit (QA run 5). Only the ones past the first 100 (by when they were made)
        // take themselves back out; each removing itself on any excess also emptied a free slot
        // (QA run 6).
        var keptIds = await db.QuickReplies.Where(q => q.BusinessId == BusinessId)
            .OrderBy(q => q.CreatedAt).ThenBy(q => q.Id).Take(MaxQuickReplies).Select(q => q.Id).ToListAsync();
        if (!keptIds.Contains(reply.Id))
        {
            db.QuickReplies.Remove(reply);
            await db.SaveChangesAsync();
            return BadRequest(new { error = "You can save up to 100 ready messages" });
        }
        return StatusCode(201, new QuickReplyDto(reply.Id, reply.Title, reply.Text));
    }

    [HttpPut("quick-replies/{id}")]
    public async Task<IActionResult> UpdateQuickReply(string id, [FromBody] SaveQuickReplyRequest req)
    {
        if (QuickReplyError(req) is { } error) return BadRequest(new { error });
        var reply = await db.QuickReplies.FirstOrDefaultAsync(q => q.Id == id && q.BusinessId == BusinessId);
        if (reply is null) return NotFound(new { error = "Not found" });
        reply.Title = TextClean.Name(req.Title);
        reply.Text = req.Text.Trim();
        await db.SaveChangesAsync();
        return Ok(new QuickReplyDto(reply.Id, reply.Title, reply.Text));
    }

    [HttpDelete("quick-replies/{id}")]
    public async Task<IActionResult> DeleteQuickReply(string id)
    {
        var reply = await db.QuickReplies.FirstOrDefaultAsync(q => q.Id == id && q.BusinessId == BusinessId);
        if (reply is null) return NotFound(new { error = "Not found" });
        db.QuickReplies.Remove(reply);
        await db.SaveChangesAsync();
        return Ok(new { ok = true });
    }

    private static string? QuickReplyError(SaveQuickReplyRequest req)
    {
        // The name is one line with no invisible characters (QA run 11), like other names.
        var title = TextClean.Name(req.Title ?? "");
        var text = (req.Text ?? "").Trim();
        if (title.Length == 0 || !ChatFiles.HasVisibleText(title) || !ChatFiles.HasVisibleText(text)) return "Write a name and a message";
        if (title.Length > MaxQuickReplyTitleChars) return "The name is too long";
        if (text.Length > AppChatService.MaxTextChars) return "This message is too long";
        return null;
    }
}
