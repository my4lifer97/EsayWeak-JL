using System.Security.Claims;
using BarberSaas.Api.Data;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

// Support tickets between business owners and the platform admin (SupportTicket). The owner's
// Support page shows the contact details (Support:Email / Support:Phone) and their tickets; the
// platform admin answers on /platform-admin/support. New tickets and owner replies email
// Support:Email, admin notes email the owner -- all queued (NotificationOutbox), best effort.
[ApiController]
public class SupportController(AppDbContext db, IConfiguration config, NotificationOutbox notifications) : ControllerBase
{
    public const int MaxSubjectChars = 120;
    public const int MaxTextChars = 4000;
    // Tickets one business can open in 24 hours, so a stuck form or a script can't flood the inbox.
    public const int MaxTicketsPerDay = 5;
    // Messages on one ticket, from both sides together.
    public const int MaxMessagesPerTicket = 100;

    public record SupportContactDto(string? Email, string? Phone);
    public record SupportMessageDto(string Id, bool FromAdmin, string Text, DateTime CreatedAt);
    public record OwnerTicketDto(string Id, string Reference, string Category, string Subject, string Status,
        DateTime CreatedAt, DateTime UpdatedAt, List<SupportMessageDto> Messages);
    public record AdminTicketSummaryDto(string Id, string Reference, string Category, string Subject, string Status,
        DateTime CreatedAt, DateTime UpdatedAt, string BusinessId, string BusinessName, string BusinessSlug,
        bool LastFromAdmin, int MessageCount);
    public record AdminTicketDto(string Id, string Reference, string Category, string Subject, string Status,
        DateTime CreatedAt, DateTime UpdatedAt, DateTime? ClosedAt, string BusinessId, string BusinessName, string BusinessSlug,
        string BusinessEmail, string? BusinessPhone, List<SupportMessageDto> Messages);
    public record CreateTicketRequest(string? Category, string? Subject, string? Message);
    public record TicketMessageRequest(string? Text);

    // ─── Owner ──────────────────────────────────────────────────────────────

    private string BusinessId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    [HttpGet("api/admin/support/contact")]
    [Authorize(Policy = "BusinessOnly")]
    public IActionResult Contact() => Ok(new SupportContactDto(Blank(config["Support:Email"]), Blank(config["Support:Phone"])));

    [HttpGet("api/admin/support/tickets")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> OwnerTickets()
    {
        var tickets = await db.SupportTickets.Where(t => t.BusinessId == BusinessId)
            .Include(t => t.Messages).OrderByDescending(t => t.UpdatedAt).Take(100).ToListAsync();
        return Ok(tickets.Select(ToOwnerDto));
    }

    [HttpPost("api/admin/support/tickets")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> CreateTicket([FromBody] CreateTicketRequest req)
    {
        if (!Enum.TryParse<SupportTicketCategory>(req.Category, ignoreCase: false, out var category)
            || !Enum.IsDefined(category) || int.TryParse(req.Category, out _))
            return BadRequest(new { error = "Choose a category" });
        var subject = TextClean.Name(req.Subject ?? "");
        var text = (req.Message ?? "").Trim();
        if (subject.Length == 0 || !ChatFiles.HasVisibleText(subject)) return BadRequest(new { error = "Write a subject" });
        if (subject.Length > MaxSubjectChars) return BadRequest(new { error = "The subject is too long" });
        if (!ChatFiles.HasVisibleText(text)) return BadRequest(new { error = "Write what you need help with" });
        if (text.Length > MaxTextChars) return BadRequest(new { error = "This message is too long" });

        var business = await db.Businesses.FindAsync(BusinessId);
        if (business is null) return NotFound(new { error = "Not found" });
        var since = DateTime.UtcNow.AddDays(-1);
        if (await db.SupportTickets.CountAsync(t => t.BusinessId == BusinessId && t.CreatedAt > since) >= MaxTicketsPerDay)
            return StatusCode(429, new { error = "You've opened several tickets today. Please add to an open ticket, or try again tomorrow." });

        var now = DateTime.UtcNow;
        var ticket = new SupportTicket { BusinessId = BusinessId, Category = category, Subject = subject, CreatedAt = now, UpdatedAt = now };
        ticket.Messages.Add(new SupportTicketMessage { TicketId = ticket.Id, Text = text, CreatedAt = now });
        db.SupportTickets.Add(ticket);
        await db.SaveChangesAsync();

        EmailSupport(business, ticket, $"New support ticket #{ticket.Reference}: {subject}", "opened a new support ticket", text);
        return StatusCode(201, ToOwnerDto(ticket));
    }

    [HttpPost("api/admin/support/tickets/{id}/messages")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> OwnerReply(string id, [FromBody] TicketMessageRequest req)
    {
        var ticket = await db.SupportTickets.Include(t => t.Messages).Include(t => t.Business)
            .FirstOrDefaultAsync(t => t.Id == id && t.BusinessId == BusinessId);
        if (ticket is null) return NotFound(new { error = "Not found" });
        if (ticket.Status == SupportTicketStatus.Closed)
            return Conflict(new { error = "This ticket is closed. Open a new ticket if you still need help." });
        if (MessageError(req.Text, ticket) is { } error) return error;

        var text = req.Text!.Trim();
        AddMessage(ticket, fromAdmin: false, text);
        await db.SaveChangesAsync();

        EmailSupport(ticket.Business, ticket, $"Reply on support ticket #{ticket.Reference}: {ticket.Subject}", "replied on their support ticket", text);
        return Ok(ToOwnerDto(ticket));
    }

    // ─── Platform admin ─────────────────────────────────────────────────────

    // status: "Open" (default) | "Closed" | "All".
    [HttpGet("api/platform-admin/support/tickets")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> AdminTickets([FromQuery] string? status)
    {
        var query = db.SupportTickets.AsQueryable();
        switch (status)
        {
            case null or "" or "Open": query = query.Where(t => t.Status == SupportTicketStatus.Open); break;
            case "Closed": query = query.Where(t => t.Status == SupportTicketStatus.Closed); break;
            case "All": break;
            default: return BadRequest(new { error = "status must be Open, Closed or All" });
        }
        var rows = await query.OrderByDescending(t => t.UpdatedAt).Take(200)
            .Select(t => new AdminTicketSummaryDto(t.Id, "", t.Category.ToString(), t.Subject, t.Status.ToString(),
                t.CreatedAt, t.UpdatedAt, t.BusinessId, t.Business.Name, t.Business.Slug,
                t.Messages.OrderByDescending(m => m.CreatedAt).Select(m => m.FromAdmin).FirstOrDefault(),
                t.Messages.Count))
            .ToListAsync();
        return Ok(rows.Select(r => r with { Reference = r.Id[..6].ToUpperInvariant() }));
    }

    [HttpGet("api/platform-admin/support/open-count")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> AdminOpenCount() =>
        Ok(new { count = await db.SupportTickets.CountAsync(t => t.Status == SupportTicketStatus.Open) });

    [HttpGet("api/platform-admin/support/tickets/{id}")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> AdminTicket(string id)
    {
        var ticket = await LoadForAdmin(id);
        return ticket is null ? NotFound(new { error = "Not found" }) : Ok(ToAdminDto(ticket));
    }

    // The admin's note: shown to the owner on their Support page and emailed to them.
    [HttpPost("api/platform-admin/support/tickets/{id}/messages")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> AdminReply(string id, [FromBody] TicketMessageRequest req)
    {
        var ticket = await LoadForAdmin(id);
        if (ticket is null) return NotFound(new { error = "Not found" });
        if (MessageError(req.Text, ticket) is { } error) return error;

        var text = req.Text!.Trim();
        AddMessage(ticket, fromAdmin: true, text);
        // Answering a closed ticket reopens it, so the owner can reply to the answer.
        ticket.Status = SupportTicketStatus.Open;
        ticket.ClosedAt = null;
        await db.SaveChangesAsync();

        var business = ticket.Business;
        if (!string.IsNullOrWhiteSpace(business.Email))
        {
            var lang = business.Language.ToString();
            var args = new Dictionary<string, string>
            {
                ["reference"] = ticket.Reference, ["subject"] = ticket.Subject, ["text"] = text,
                ["url"] = $"{(config["AppUrl"] ?? "").TrimEnd('/')}/admin/support",
            };
            notifications.AddOwnerEmail(business.Email, I18nService.T(lang, "email.supportReplySubject", args),
                I18nService.T(lang, "email.supportReplyBody", args), $"support reply email to the owner of business {business.Id}");
        }
        return Ok(ToAdminDto(ticket));
    }

    [HttpPost("api/platform-admin/support/tickets/{id}/close")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public Task<IActionResult> Close(string id) => SetStatus(id, SupportTicketStatus.Closed);

    [HttpPost("api/platform-admin/support/tickets/{id}/reopen")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public Task<IActionResult> Reopen(string id) => SetStatus(id, SupportTicketStatus.Open);

    private async Task<IActionResult> SetStatus(string id, SupportTicketStatus status)
    {
        var ticket = await LoadForAdmin(id);
        if (ticket is null) return NotFound(new { error = "Not found" });
        ticket.Status = status;
        ticket.ClosedAt = status == SupportTicketStatus.Closed ? DateTime.UtcNow : null;
        await db.SaveChangesAsync();
        return Ok(ToAdminDto(ticket));
    }

    // ─── Helpers ────────────────────────────────────────────────────────────

    private Task<SupportTicket?> LoadForAdmin(string id) =>
        db.SupportTickets.Include(t => t.Messages).Include(t => t.Business).FirstOrDefaultAsync(t => t.Id == id);

    private IActionResult? MessageError(string? raw, SupportTicket ticket)
    {
        var text = (raw ?? "").Trim();
        if (!ChatFiles.HasVisibleText(text)) return BadRequest(new { error = "Write a message" });
        if (text.Length > MaxTextChars) return BadRequest(new { error = "This message is too long" });
        if (ticket.Messages.Count >= MaxMessagesPerTicket)
            return BadRequest(new { error = "This ticket has too many messages. Please open a new ticket." });
        return null;
    }

    private void AddMessage(SupportTicket ticket, bool fromAdmin, string text)
    {
        var now = DateTime.UtcNow;
        // The ticket is tracked, so adding to its collection inserts the row.
        ticket.Messages.Add(new SupportTicketMessage { TicketId = ticket.Id, FromAdmin = fromAdmin, Text = text, CreatedAt = now });
        ticket.UpdatedAt = now;
    }

    // To Support:Email through the system sender (Brevo in production). Skipped when unset.
    private void EmailSupport(Business business, SupportTicket ticket, string subject, string action, string text)
    {
        var to = Blank(config["Support:Email"]);
        if (to is null) return;
        var adminUrl = $"{(config["AppUrl"] ?? "").TrimEnd('/')}/platform-admin/support?ticket={ticket.Id}";
        var body =
            $"{business.Name} ({business.Slug}) {action}.\n\n" +
            $"Ticket #{ticket.Reference} -- {CategoryLabel(ticket.Category)}\n" +
            $"Subject: {ticket.Subject}\n\n" +
            $"{text}\n\n" +
            $"Owner email: {business.Email}\n" +
            $"Owner phone: {(string.IsNullOrWhiteSpace(business.Phone) ? "(none)" : business.Phone)}\n\n" +
            $"Open the ticket: {adminUrl}\n";
        notifications.Add($"support ticket email for business {business.Id}",
            sp => sp.GetRequiredService<IEmailSender>().SendAsync(to, subject, body));
    }

    private static string CategoryLabel(SupportTicketCategory c) => c switch
    {
        SupportTicketCategory.WhatsAppBot => "WhatsApp bot",
        SupportTicketCategory.Appointments => "Appointments & calendar",
        SupportTicketCategory.Account => "Account & login",
        SupportTicketCategory.Payment => "Payment",
        SupportTicketCategory.Suggestion => "Suggestion",
        SupportTicketCategory.DeleteAccount => "Delete my account",
        _ => "Other",
    };

    private static string? Blank(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    private static List<SupportMessageDto> Messages(SupportTicket t) =>
        t.Messages.OrderBy(m => m.CreatedAt).ThenBy(m => m.FromAdmin)
            .Select(m => new SupportMessageDto(m.Id, m.FromAdmin, m.Text, m.CreatedAt)).ToList();

    private static OwnerTicketDto ToOwnerDto(SupportTicket t) => new(t.Id, t.Reference, t.Category.ToString(), t.Subject,
        t.Status.ToString(), t.CreatedAt, t.UpdatedAt, Messages(t));

    private static AdminTicketDto ToAdminDto(SupportTicket t) => new(t.Id, t.Reference, t.Category.ToString(), t.Subject,
        t.Status.ToString(), t.CreatedAt, t.UpdatedAt, t.ClosedAt, t.BusinessId, t.Business.Name, t.Business.Slug,
        t.Business.Email, t.Business.Phone, Messages(t));
}
