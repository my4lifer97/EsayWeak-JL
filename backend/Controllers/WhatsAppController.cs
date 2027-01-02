using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

// What the self-hosted whatsapp-bridge reports about the linked numbers. WhatsApp is only an
// outgoing channel (sign-in codes, reminders, notices): the chatbot that answered customers was
// removed on 2027-01-02, and customers talk to the business in the app's chat (AppChatController).
// The bridge still reports every message it sees, so those endpoints stay and answer "nothing to
// do"; its stored chats and settings columns stay in the database, unused.
[ApiController]
[Route("api/whatsapp")]
public class WhatsAppController(AppDbContext db, IConfiguration config, ILogger<WhatsAppController> logger) : ControllerBase
{
    // One session report at a time per business (striped, so memory stays bounded).
    private static readonly SemaphoreSlim[] SessionLocks =
        Enumerable.Range(0, 64).Select(_ => new SemaphoreSlim(1, 1)).ToArray();

    // Asked before the bridge downloads a file someone sent the number: nothing keeps those.
    [HttpPost("bridge/media-wanted")]
    [RequireBridgeSecret]
    public IActionResult BridgeMediaWanted() => Ok(new { wanted = false });

    // A message to the number. Never answered: a null reply makes the bridge send nothing.
    // The body isn't bound, so a long message can't be a 400 the bridge then logs as a failure.
    [HttpPost("bridge/inbound")]
    [RequireBridgeSecret]
    public IActionResult BridgeInbound() => Ok(new { reply = (string?)null });

    // A message the owner typed on the linked phone.
    [HttpPost("bridge/outgoing")]
    [RequireBridgeSecret]
    public IActionResult BridgeOutgoing() => Ok(new { ok = true, recorded = false });

    public record BridgeSessionEventRequest(string BusinessId, string Event, string? PhoneNumber);

    // The bridge reports a session WhatsApp itself ended ("loggedOut": the device was removed on
    // the phone, or WhatsApp dropped it). The bridge deletes the saved session then, so nothing
    // goes out until someone links it again -- on 2026-10-20 that went unnoticed overnight.
    // An admin's own Unlink isn't reported. Clears Business.WhatsAppNumber (the admin page then
    // offers "Link WhatsApp" again, QA run 4), logs it on the business's activity feed and emails
    // the platform admin (Brevo, not Gmail). A repeat while the number is still cleared and within
    // 10 minutes (a bridge retry whose first attempt did get through) only answers 200; a logout
    // after a re-link is reported again. One at a time per business, so parallel retries can't
    // both get through the check.
    [HttpPost("bridge/session-event")]
    [RequireBridgeSecret]
    public async Task<IActionResult> BridgeSessionEvent([FromBody] BridgeSessionEventRequest req, [FromServices] PlatformAdminAlerts alerts)
    {
        if (req.Event is not ("loggedOut" or "connected")) return BadRequest(new { error = "Unknown event" });
        var eventLock = SessionLocks[(req.BusinessId.GetHashCode() & int.MaxValue) % SessionLocks.Length];
        await eventLock.WaitAsync();
        try
        {
            return req.Event == "connected" ? await HandleConnectedAsync(req, alerts) : await HandleLoggedOutAsync(req, alerts);
        }
        finally
        {
            eventLock.Release();
        }
    }

    // The bridge's session is up (after a scan, a restart or a reconnect): the number is saved
    // here too. It used to be written only by the admin page's status poll during a QR link, so a
    // session that came up with nobody watching (2026-10-25: after a logout had cleared it) left
    // WhatsAppNumber empty -- no confirmations or reminders.
    // A number another business already has is saved too (that one may just be stale), but the
    // platform admin is told (PlatformAdminAlerts.WarnIfNumberSharedAsync, after the save).
    private async Task<IActionResult> HandleConnectedAsync(BridgeSessionEventRequest req, PlatformAdminAlerts alerts)
    {
        var business = await db.Businesses.FindAsync(req.BusinessId);
        if (business is null) return NotFound();
        if (!PhoneNormalizer.IsValid(req.PhoneNumber)) return BadRequest(new { error = "Invalid request" });

        var number = PhoneNormalizer.Normalize(req.PhoneNumber!);
        if (business.WhatsAppNumber == number) return Ok();
        var old = business.WhatsAppNumber;
        business.WhatsAppNumber = number;
        db.ActivityLogs.Add(new ActivityLog
        {
            BusinessId = business.Id,
            Action = "WhatsAppLink.Connected",
            Description = $"WhatsApp number: {(string.IsNullOrEmpty(old) ? "(none)" : $"\"{old}\"")} → \"{number}\" (connected)",
            Method = "POST",
            Path = Request.Path.ToString(),
            StatusCode = 200,
        });
        await db.SaveChangesAsync();
        await alerts.WarnIfNumberSharedAsync(business);
        return Ok();
    }

    private async Task<IActionResult> HandleLoggedOutAsync(BridgeSessionEventRequest req, PlatformAdminAlerts alerts)
    {
        var business = await db.Businesses.FindAsync(req.BusinessId);
        if (business is null) return NotFound();

        const string action = "WhatsAppLink.LoggedOut";
        var since = DateTime.UtcNow.AddMinutes(-10);
        if (business.WhatsAppNumber is null
            && await db.ActivityLogs.AnyAsync(a => a.BusinessId == business.Id && a.Action == action && a.CreatedAt > since))
            return Ok();

        // Shown in the row and the email, so only a real phone number.
        var reported = PhoneNormalizer.IsValid(req.PhoneNumber) ? PhoneNormalizer.Normalize(req.PhoneNumber!) : null;
        var number = reported ?? business.WhatsAppNumber;
        business.WhatsAppNumber = null;
        db.ActivityLogs.Add(new ActivityLog
        {
            BusinessId = business.Id,
            Action = action,
            Description = $"WhatsApp number logged out by WhatsApp: {number ?? "(unknown number)"}. Nothing is sent from it until it's linked again",
            Method = "POST",
            Path = Request.Path.ToString(),
            StatusCode = 200,
        });
        await db.SaveChangesAsync();

        var appUrl = config["AppUrl"] ?? "";
        try
        {
            await alerts.SendAsync(
                $"Action needed: WhatsApp for {business.Name} was logged out",
                $"WhatsApp logged out the number {number ?? "(unknown)"} of \"{business.Name}\" (/{business.Slug}) " +
                $"at {AppClock.Now:yyyy-MM-dd HH:mm} (Israel time).\n\n" +
                "Until it's linked again, reminders, waitlist offers and booking confirmations " +
                "from that number aren't sent.\n\n" +
                "This usually means the device was removed under WhatsApp > Linked devices on the phone, " +
                "or WhatsApp ended the session. To fix it, open the business in the platform admin and " +
                $"click Link WhatsApp, then scan the QR code with that phone:\n{appUrl}/platform-admin/businesses/{business.Id}");
        }
        catch (Exception ex)
        {
            // The activity row is saved, so it still shows on the business page.
            logger.LogError(ex, "Failed to email the WhatsApp logout alert for business {BusinessId}", business.Id);
        }
        return Ok();
    }
}
