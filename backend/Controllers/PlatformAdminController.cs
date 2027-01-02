using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using BarberSaas.Api.Data;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

[ApiController]
[Route("api/platform-admin")]
public class PlatformAdminController(
    AppDbContext db, PlatformAdminJwtService adminJwt, JwtService businessJwt, CustomerJwtService customerJwt,
    IConfiguration config, ILogger<PlatformAdminController> logger,
    ReviewService reviews, IWhatsAppBridgeClient whatsAppBridge, WhatsAppLinkingService whatsAppLinking,
    IOwnerEmailSender ownerEmailSender, NotificationOutbox notifications) : ControllerBase
{
    private string AdminId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    // ─── Bootstrap & login ──────────────────────────────────────────────────

    [HttpGet("bootstrap-available")]
    public async Task<IActionResult> BootstrapAvailable()
    {
        var available = !await db.PlatformAdmins.AnyAsync();
        return Ok(new { available });
    }

    // Only ever succeeds once -- creates the first (and, for now, only) platform admin account.
    // Always 403s once one exists, so this can stay a public endpoint without becoming an
    // open door.
    // Two calls at once could both pass the "none yet" check and make two admins (QA run 9).
    private static readonly SemaphoreSlim BootstrapLock = new(1, 1);

    [HttpPost("bootstrap")]
    public async Task<IActionResult> Bootstrap([FromBody] PlatformAdminBootstrapRequest req)
    {
        await BootstrapLock.WaitAsync();
        try { return await BootstrapLocked(req); }
        finally { BootstrapLock.Release(); }
    }

    private async Task<IActionResult> BootstrapLocked(PlatformAdminBootstrapRequest req)
    {
        if (await db.PlatformAdmins.AnyAsync())
            return StatusCode(403, new { error = "An admin account already exists." });
        if (string.IsNullOrWhiteSpace(req.Email) || !EmailAddress.IsValid(req.Email.Trim()))
            return BadRequest(new { error = "Invalid email" });
        if (string.IsNullOrWhiteSpace(req.Password) || req.Password.Length < 8)
            return BadRequest(new { error = "Password must be at least 8 characters" });
        if (string.IsNullOrWhiteSpace(req.Name))
            return BadRequest(new { error = "Name is required" });

        var admin = new PlatformAdmin
        {
            Email = req.Email.Trim().ToLower(),
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.Password),
            Name = TextClean.Name(req.Name),
        };
        if (admin.Name.Length == 0)
            return BadRequest(new { error = "Name is required" });
        db.PlatformAdmins.Add(admin);
        await db.SaveChangesAsync();

        var token = adminJwt.Generate(admin.Id, admin.Email, admin.Name);
        return StatusCode(201, new PlatformAdminLoginResponse(token, admin.Id, admin.Name, admin.Email));
    }

    private static readonly Lazy<string> TimingDummyHash = new(() => BCrypt.Net.BCrypt.HashPassword(Guid.NewGuid().ToString()));

    [HttpPost("login")]
    public async Task<IActionResult> Login([FromBody] PlatformAdminLoginRequest req, [FromServices] LoginThrottle throttle)
    {
        // Case/whitespace-insensitive: mobile keyboards auto-capitalize and append spaces.
        var email = (req.Email ?? "").Trim().ToLower();
        var ip = HttpContext.Connection.RemoteIpAddress?.ToString();
        if (throttle.RetryAfter("platform-admin", email, ip, DateTime.UtcNow) is { } wait)
        {
            Response.Headers.RetryAfter = ((int)Math.Ceiling(wait.TotalSeconds)).ToString();
            return StatusCode(429, new { error = LoginThrottle.TooManyAttemptsMessage(wait) });
        }

        var admin = await db.PlatformAdmins.FirstOrDefaultAsync(a => a.Email.ToLower() == email);
        // A BCrypt verify for an unknown email too, like owner login, so timing doesn't tell.
        if (!BCrypt.Net.BCrypt.Verify(req.Password, admin?.PasswordHash ?? TimingDummyHash.Value) || admin is null)
        {
            throttle.RecordFailure("platform-admin", email, ip, DateTime.UtcNow);
            return Unauthorized(new { error = "Invalid email or password" });
        }
        throttle.RecordSuccess("platform-admin", email, ip);

        var token = adminJwt.Generate(admin.Id, admin.Email, admin.Name);
        return Ok(new PlatformAdminLoginResponse(token, admin.Id, admin.Name, admin.Email));
    }

    // ─── System health ──────────────────────────────────────────────────────

    // Backs the dashboard warning when owner emails (Gmail) are failing -- see OwnerEmailHealth.
    [HttpGet("system-health")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public IActionResult GetSystemHealth([FromServices] OwnerEmailHealth ownerEmailHealth) =>
        Ok(new { ownerEmail = ownerEmailHealth.GetSnapshot() });

    // "Check again" button -- e.g. right after replacing the Gmail refresh token.
    [HttpPost("system-health/owner-email/check")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> CheckOwnerEmail([FromServices] OwnerEmailMonitor monitor, [FromServices] OwnerEmailHealth ownerEmailHealth)
    {
        await monitor.CheckNowAsync();
        return Ok(new { ownerEmail = ownerEmailHealth.GetSnapshot() });
    }

    // ─── Businesses ────────────────────────────────────────────────────────────

    [HttpGet("businesses")]
    [Authorize(Policy = "PlatformAdminOnly")]
    // Both lists: case-insensitive search (lower(), not ILike, which SQLite tests can't run) and
    // paged as PagedResult. They used to be case-sensitive and stop silently at 50 rows.
    public async Task<IActionResult> SearchBusinesses([FromQuery] string? search, [FromQuery] int page = 1, [FromQuery] int pageSize = 50)
    {
        var query = db.Businesses.AsQueryable();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            // Username too: support usually hears the login name from the owner (QA run 3).
            query = query.Where(b => b.Name.ToLower().Contains(term) || b.Email.ToLower().Contains(term) || b.Slug.ToLower().Contains(term)
                || (b.Username != null && b.Username.ToLower().Contains(term)));
        }

        return Ok(await Page(query.OrderByDescending(b => b.CreatedAt)
            .Select(b => new PlatformAdminBusinessSummaryDto(b.Id, b.Name, b.Email, b.Slug, b.SubscriptionStatus.ToString())), page, pageSize));
    }

    private static async Task<PagedResult<T>> Page<T>(IQueryable<T> ordered, int page, int pageSize)
    {
        page = Math.Clamp(page, 1, 100_000); // (page - 1) * pageSize overflowed into a 500 (QA run 6)
        pageSize = Math.Clamp(pageSize, 1, 100);
        var total = await ordered.CountAsync();
        var items = await ordered.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();
        return new PagedResult<T>(items, page, pageSize, total, page * pageSize < total);
    }

    [HttpGet("businesses/{id}")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> GetBusiness(string id)
    {
        var b = await db.Businesses.FindAsync(id);
        if (b is null) return NotFound();
        return Ok(new PlatformAdminBusinessDetailDto(
            b.Id, b.Name, b.Email, b.Slug, b.Phone, b.Username,
            b.TrialEndsAt, b.SubscriptionStatus.ToString(), b.CreatedAt, b.WhatsAppNumber, b.IsDisabled, b.PaidUntil));
    }

    // Owners who pay the admin directly (not through Cardcom). A date makes the business ACTIVE;
    // clearing it returns one that never paid by card to TRIAL. A date in the past is refused: it
    // would alert straight away, and the owner's page would call a paid account ended.
    [HttpPut("businesses/{id}/paid-until")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> SetPaidUntil(string id, [FromBody] SetPaidUntilRequest req)
    {
        var b = await db.Businesses.FindAsync(id);
        if (b is null) return NotFound();

        DateOnly? paidUntil = null;
        if (!string.IsNullOrWhiteSpace(req.PaidUntil))
        {
            if (!DateOnly.TryParseExact(req.PaidUntil.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
                return BadRequest(new { error = "Invalid date" });
            if (parsed < DateOnly.FromDateTime(AppClock.Now))
                return BadRequest(new { error = "The date can't be in the past" });
            // A year typo (2062 for 2026) would mean the "ended" alert never comes (QA run 11).
            if (parsed > DateOnly.FromDateTime(AppClock.Now).AddYears(MaxPaidYearsAhead))
                return BadRequest(new { error = $"The date can be at most {MaxPaidYearsAhead} years ahead" });
            paidUntil = parsed;
        }
        // The same date again still revives an EXPIRED business (QA run 11).
        if (b.PaidUntil == paidUntil && (paidUntil is null || b.SubscriptionStatus == SubStatus.ACTIVE))
            return Ok(new { b.Id, b.PaidUntil, SubscriptionStatus = b.SubscriptionStatus.ToString() });

        var previous = b.PaidUntil;
        b.PaidUntil = paidUntil;
        if (paidUntil is not null) b.SubscriptionStatus = SubStatus.ACTIVE;
        else if (b.CardcomToken is null) b.SubscriptionStatus = SubStatus.TRIAL;

        db.ActivityLogs.Add(new ActivityLog
        {
            BusinessId = b.Id,
            ImpersonatedByPlatformAdminId = AdminId,
            Action = $"{nameof(PlatformAdminController)}.{nameof(SetPaidUntil)}",
            Description = $"Paid until: {previous?.ToString("yyyy-MM-dd") ?? "none"} → {paidUntil?.ToString("yyyy-MM-dd") ?? "none"}",
            Method = "PUT",
            Path = Request.Path.ToString(),
            StatusCode = 200,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = AdminUserAgent,
        });
        await db.SaveChangesAsync();

        return Ok(new { b.Id, b.PaidUntil, SubscriptionStatus = b.SubscriptionStatus.ToString() });
    }

    private const int MaxPaidYearsAhead = 2;

    // The dashboard's list, so a missed alert email still leaves a visible record.
    [HttpGet("paid-period-ended")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> GetPaidPeriodEnded()
    {
        var today = DateOnly.FromDateTime(AppClock.Now);
        return Ok(await db.Businesses
            .Where(b => !b.IsDisabled && b.PaidUntil != null && b.PaidUntil < today)
            .OrderBy(b => b.PaidUntil)
            .Select(b => new PaidPeriodEndedDto(b.Id, b.Name, b.Slug, b.PaidUntil!.Value))
            .ToListAsync());
    }

    // "Active Directory"-style account lock -- blocks login, password reset/email verification, and
    // every BusinessOnly action on an already-issued token (BlockDisabledBusinessFilter). It also
    // stops taking bookings (BookingRules: left out of the directory, booking and the bot's links
    // refused), and gets no reminders or waitlist offers; customers can still see and cancel what
    // they booked. Owner actions through impersonation still notify customers.
    [HttpPost("businesses/{id}/disable")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> DisableBusiness(string id)
    {
        var b = await db.Businesses.FindAsync(id);
        if (b is null) return NotFound();
        // Already disabled: nothing changes, so no second "enabled → disabled" row (QA run 3).
        if (b.IsDisabled) return Ok(new { b.Id, b.IsDisabled });

        b.IsDisabled = true;
        db.ActivityLogs.Add(new ActivityLog
        {
            BusinessId = b.Id,
            ImpersonatedByPlatformAdminId = AdminId,
            Action = $"{nameof(PlatformAdminController)}.{nameof(DisableBusiness)}",
            Description = "Account: enabled → disabled",
            Method = "POST",
            Path = Request.Path.ToString(),
            StatusCode = 200,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = AdminUserAgent,
        });
        await db.SaveChangesAsync();

        return Ok(new { b.Id, b.IsDisabled });
    }

    [HttpPost("businesses/{id}/enable")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> EnableBusiness(string id)
    {
        var b = await db.Businesses.FindAsync(id);
        if (b is null) return NotFound();
        if (!b.IsDisabled) return Ok(new { b.Id, b.IsDisabled });

        b.IsDisabled = false;
        db.ActivityLogs.Add(new ActivityLog
        {
            BusinessId = b.Id,
            ImpersonatedByPlatformAdminId = AdminId,
            Action = $"{nameof(PlatformAdminController)}.{nameof(EnableBusiness)}",
            Description = "Account: disabled → enabled",
            Method = "POST",
            Path = Request.Path.ToString(),
            StatusCode = 200,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = AdminUserAgent,
        });
        await db.SaveChangesAsync();

        return Ok(new { b.Id, b.IsDisabled });
    }

    // Temporary mode mirrors ApproveBusinessOwnerRequest's temp-password mechanics exactly
    // (generate + hash + MustChangePassword=true); custom mode sets an exact password with no
    // forced change, since the admin picked it deliberately. Never logs the actual password --
    // ActivityLog rows here are metadata only, matching every other action in this controller.
    // Ten NUL characters were stored as a password nobody can type (QA run 10).
    private const string PasswordControlCharError = "The text contains characters that aren't allowed.";

    [HttpPost("businesses/{id}/reset-password")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> ResetBusinessPassword(string id, [FromBody] PlatformAdminResetPasswordRequest req)
    {
        var b = await db.Businesses.FindAsync(id);
        if (b is null) return NotFound();

        string? tempPassword = null;
        bool emailSent = false;

        if (req.Temporary)
        {
            // A caller-supplied value is the composer's "Set password now" for a password it
            // already generated and showed (see GenerateTempPassword below).
            if (req.NewPassword is not null && (req.NewPassword.Length < 6 || string.IsNullOrWhiteSpace(req.NewPassword)))
                return BadRequest(new { error = "Password must be at least 6 characters" });
            if (req.NewPassword?.Any(char.IsControl) == true) return BadRequest(new { error = PasswordControlCharError });
            tempPassword = req.NewPassword ?? GenerateTempPassword();
            b.PasswordHash = BCrypt.Net.BCrypt.HashPassword(tempPassword);
            b.MustChangePassword = true;
            // Silent: the owner-email composer just wants the generated value to include in its
            // own admin-composed message -- the system's own generic reset email would otherwise
            // fire in parallel and undercut the whole point of the composer's "choose exactly what
            // gets sent" promise.
            if (!req.Silent)
                emailSent = await SendPasswordResetEmailAsync(b, tempPassword);
        }
        else
        {
            if (string.IsNullOrWhiteSpace(req.NewPassword) || req.NewPassword.Length < 6)
                return BadRequest(new { error = "Password must be at least 6 characters" });
            if (req.NewPassword.Any(char.IsControl)) return BadRequest(new { error = PasswordControlCharError });

            b.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.NewPassword);
            b.MustChangePassword = false;
        }

        db.ActivityLogs.Add(new ActivityLog
        {
            BusinessId = b.Id,
            ImpersonatedByPlatformAdminId = AdminId,
            Action = $"{nameof(PlatformAdminController)}.{nameof(ResetBusinessPassword)}",
            Description = req.Temporary ? "Password reset (temporary)" : "Password reset (admin-set)",
            Method = "POST",
            Path = Request.Path.ToString(),
            StatusCode = 200,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = AdminUserAgent,
        });
        await db.SaveChangesAsync();

        return Ok(new PlatformAdminResetPasswordResponse(tempPassword, emailSent));
    }

    // Best-effort, same reasoning as SendApprovalEmailAsync -- a failed send must never fail the
    // reset itself; the admin always still has the temp password in the response to relay by hand.
    private async Task<bool> SendPasswordResetEmailAsync(Business business, string tempPassword)
    {
        var appUrl = (config["AppUrl"] ?? "").TrimEnd('/');
        var loginUrl = string.IsNullOrEmpty(appUrl) ? $"the {Brand.Name} sign-in page" : $"{appUrl}/admin/login";
        try
        {
            // The owner Gmail sender, like every email to an owner: the system chain (Brevo) said
            // "Emailed" while the Gmail health banner reported owner emails failing (QA run 3).
            await ownerEmailSender.SendAsync(business.Email, $"Your {Brand.Name} password was reset",
                $"Hi {business.Name},\n\n" +
                "Your password was reset by an administrator.\n\n" +
                $"Sign in: {loginUrl}\n" +
                $"Temporary password: {tempPassword}\n\n" +
                "You'll be asked to choose your own password the next time you sign in.\n");
            return true;
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to send password-reset email for business {BusinessId}", business.Id);
            return false;
        }
    }

    // Links a business's WhatsApp chatbot to a real, self-hosted (Baileys) session via
    // whatsapp-bridge -- see Business.WhatsAppNumber and BridgeWhatsAppSender. Business.WhatsAppNumber
    // itself is only ever written by WhatsAppLinkingService.GetStatusAndRecordAsync, once the bridge
    // reports a successful link -- these endpoints (plus the token-based ones below) just proxy the
    // bridge's linking flow. See CreateWhatsAppLinkToken for the shareable-link variant of this.
    [HttpPost("businesses/{id}/whatsapp/link")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> StartWhatsAppLink(string id)
    {
        var exists = await db.Businesses.AnyAsync(b => b.Id == id);
        if (!exists) return NotFound();

        var status = await whatsAppBridge.StartLinkAsync(id);
        return Ok(status);
    }

    [HttpGet("businesses/{id}/whatsapp/status")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> GetWhatsAppLinkStatus(string id)
    {
        var b = await db.Businesses.FindAsync(id);
        if (b is null) return NotFound();

        var status = await whatsAppLinking.GetStatusAndRecordAsync(
            b, AdminId, "GET", Request.Path.ToString(), HttpContext.Connection.RemoteIpAddress?.ToString());
        return Ok(status);
    }

    // Generates a short-lived, opaque link the admin can hand off (over any channel) to the
    // business owner, so the owner can complete the QR scan themselves on their own screen instead
    // of the admin relaying a screenshot that goes stale within seconds -- see WhatsAppLinkToken
    // and WhatsAppLinkController. The admin still initiates every session; this only removes the
    // admin as a manual relay for the scan step.
    [HttpPost("businesses/{id}/whatsapp/link-token")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> CreateWhatsAppLinkToken(string id)
    {
        var exists = await db.Businesses.AnyAsync(b => b.Id == id);
        if (!exists) return NotFound();

        var token = await whatsAppLinking.CreateTokenAsync(id, AdminId);
        var appUrl = config["AppUrl"];
        return Ok(new { token = token.Id, url = $"{appUrl}/wa-link/{token.Id}" });
    }

    [HttpDelete("businesses/{id}/whatsapp/link")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> UnlinkWhatsApp(string id)
    {
        var b = await db.Businesses.FindAsync(id);
        if (b is null) return NotFound();
        // A link page still open could start a new session for 30 minutes after this (QA run 7).
        var now = DateTime.UtcNow;
        await db.WhatsAppLinkTokens.Where(t => t.BusinessId == id && t.ExpiresAt > now)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.ExpiresAt, now));

        // A bridge outage must not block unlinking: clearing WhatsAppNumber alone already stops the
        // bot (inbound messages are matched by it, sends need it). The stale bridge session is
        // reported back so the admin can unlink again once the bridge is up.
        var bridgeUnreachable = false;
        try { await whatsAppBridge.UnlinkAsync(id); }
        catch (WhatsAppBridgeUnavailableException ex)
        {
            logger.LogWarning(ex, "WhatsApp bridge unreachable while unlinking business {BusinessId}", id);
            bridgeUnreachable = true;
        }

        var old = b.WhatsAppNumber;
        b.WhatsAppNumber = null;
        // Nothing was linked: the bridge call above still clears any stale session, but there's no
        // change to log (it used to write "\"\" → (unlinked)", QA run 3).
        if (old is not null)
        {
            db.ActivityLogs.Add(new ActivityLog
            {
                BusinessId = b.Id,
                ImpersonatedByPlatformAdminId = AdminId,
                Action = $"{nameof(PlatformAdminController)}.{nameof(UnlinkWhatsApp)}",
                Description = $"WhatsApp number: \"{old}\" → (unlinked)",
                Method = "DELETE",
                Path = Request.Path.ToString(),
                StatusCode = 200,
                IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
                UserAgent = AdminUserAgent,
            });
        }
        await db.SaveChangesAsync();

        return Ok(new { b.Id, b.WhatsAppNumber, bridgeUnreachable });
    }

    // The platform's own WhatsApp number (PlatformWhatsApp): sends customer login codes for
    // logins that don't come from a business page. Same bridge flow as a business's link above,
    // but nothing is stored here -- the bridge's session is the only state.
    [HttpGet("platform-whatsapp/status")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> GetPlatformWhatsAppStatus() =>
        Ok(await whatsAppBridge.GetStatusAsync(PlatformWhatsApp.SessionId));

    [HttpPost("platform-whatsapp/link")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> StartPlatformWhatsAppLink() =>
        Ok(await whatsAppBridge.StartLinkAsync(PlatformWhatsApp.SessionId));

    [HttpDelete("platform-whatsapp/link")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> UnlinkPlatformWhatsApp()
    {
        await whatsAppBridge.UnlinkAsync(PlatformWhatsApp.SessionId);
        logger.LogInformation("Platform admin {AdminId} unlinked the platform WhatsApp number", AdminId);
        return Ok();
    }

    // Backs the platform-admin panel's owner-email composer: the admin picks exactly which pieces
    // (username, password, chatbot link, any combination) to include, previews the exact text, and
    // this just sends whatever was composed -- no server-side templating, so the preview the admin
    // saw is exactly the email that goes out. Sent via the admin's own Gmail (IOwnerEmailSender),
    // not the system IEmailSender chain -- see IOwnerEmailSender for why.
    // Only generates a value for the composer to show -- the account is untouched until the email
    // carrying it is sent (EmailOwner's NewTempPassword) or the admin clicks "Set password now".
    // Used to call reset-password directly, which changed the real password before anything was
    // sent: a closed composer or a failed Gmail send left the owner locked out.
    [HttpPost("businesses/{id}/generate-temp-password")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> GenerateTempPasswordForComposer(string id)
    {
        if (!await db.Businesses.AnyAsync(b => b.Id == id)) return NotFound();
        return Ok(new { tempPassword = GenerateTempPassword() });
    }

    [HttpPost("businesses/{id}/email")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> EmailOwner(string id, [FromBody] EmailOwnerRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.Subject) || string.IsNullOrWhiteSpace(req.Body))
            return BadRequest(new { error = "Subject and body are required" });
        // Refused before sending: a NUL went out in the email, then failed the save, so a reset
        // password was mailed but never stored (QA run 9).
        if (req.Subject.Contains('\0') || req.Body.Contains('\0'))
            return BadRequest(new { error = "The text contains characters that aren't allowed." });

        var gmailConfigured = !string.IsNullOrEmpty(config["Gmail:ClientId"])
            && !string.IsNullOrEmpty(config["Gmail:ClientSecret"])
            && !string.IsNullOrEmpty(config["Gmail:RefreshToken"]);
        if (!gmailConfigured && !BrevoOwnerEmailSender.IsSelected(config))
            return StatusCode(503, new { error = "Gmail isn't configured yet -- set Gmail:ClientId/ClientSecret/RefreshToken/FromEmail." });

        // Only apply a password the owner will actually see in this email.
        if (req.NewTempPassword is not null && (req.NewTempPassword.Length < 6 || !req.Body.Contains(req.NewTempPassword)))
            return BadRequest(new { error = "The new password must appear in the email body" });

        var b = await db.Businesses.FindAsync(id);
        if (b is null) return NotFound();

        try
        {
            await ownerEmailSender.SendAsync(b.Email, req.Subject, req.Body);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to email business owner {BusinessId}", id);
            return StatusCode(502, new
            {
                error = req.NewTempPassword is null
                    ? "Could not send the email. Please try again shortly."
                    : "Could not send the email. The owner's password was NOT changed.",
            });
        }

        // Sent -- now the password in it becomes real.
        if (req.NewTempPassword is not null)
        {
            b.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.NewTempPassword);
            b.MustChangePassword = true;
            db.ActivityLogs.Add(new ActivityLog
            {
                BusinessId = b.Id,
                ImpersonatedByPlatformAdminId = AdminId,
                Action = $"{nameof(PlatformAdminController)}.{nameof(ResetBusinessPassword)}",
                Description = "Password reset (temporary, emailed to owner)",
                Method = "POST",
                Path = Request.Path.ToString(),
                StatusCode = 200,
                IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = AdminUserAgent,
            });
        }

        db.ActivityLogs.Add(new ActivityLog
        {
            BusinessId = b.Id,
            ImpersonatedByPlatformAdminId = AdminId,
            Action = $"{nameof(PlatformAdminController)}.{nameof(EmailOwner)}",
            // One line: the subject is as typed, line breaks included (QA run 10).
            Description = $"Emailed owner: \"{TextClean.Name(req.Subject)}\"",
            Method = "POST",
            Path = Request.Path.ToString(),
            StatusCode = 200,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = AdminUserAgent,
        });
        await db.SaveChangesAsync();

        return Ok(new { ok = true });
    }

    // The platform admin's own actions (disable, password reset, emails, starting an impersonation,
    // WhatsApp linking) also store its id in ImpersonatedByPlatformAdminId, so only the other rows
    // were done with an impersonation token.
    private static readonly System.Linq.Expressions.Expression<Func<ActivityLog, PlatformAdminActivityLogDto>> ActivityLogDto =
        a => new PlatformAdminActivityLogDto(
            a.Id, a.Action, a.Description, a.Method, a.Path, a.StatusCode, a.IpAddress, a.UserAgent, a.CreatedAt,
            a.ImpersonatedByPlatformAdminId != null
                && !a.Action.StartsWith("PlatformAdminController.") && !a.Action.StartsWith("WhatsAppLink."),
            a.ImpersonatedByPlatformAdminId != null
                && (a.Action.StartsWith("PlatformAdminController.") || a.Action.StartsWith("WhatsAppLink.")));

    [HttpGet("businesses/{id}/activity")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> GetBusinessActivity(string id)
    {
        var logs = await db.ActivityLogs.Where(a => a.BusinessId == id)
            .OrderByDescending(a => a.CreatedAt).Take(200)
            .Select(ActivityLogDto)
            .ToListAsync();
        return Ok(logs);
    }

    [HttpPost("businesses/{id}/impersonate")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> ImpersonateBusiness(string id)
    {
        var b = await db.Businesses.FindAsync(id);
        if (b is null) return NotFound();

        var token = businessJwt.GenerateImpersonation(b.Id, b.Email, b.Name, b.Slug, AdminId);
        await LogImpersonation(businessId: b.Id, customerAccountId: null, "ImpersonateBusiness");

        return Ok(new PlatformAdminImpersonateResponse(token));
    }

    // ─── Customers ──────────────────────────────────────────────────────────

    [HttpGet("customers")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> SearchCustomers([FromQuery] string? search, [FromQuery] int page = 1, [FromQuery] int pageSize = 50)
    {
        var query = db.CustomerAccounts.AsQueryable();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            // Phones are stored in E.164, so "050-111..." also matches as "+97250111...".
            var phone = PhoneNormalizer.IsValid(term) ? PhoneNormalizer.Normalize(term) : term;
            // Match against the concatenated "First Last" rather than Name/FamilyName
            // separately -- a full-name search like "Waitlist Customer" spans both columns, and
            // this alone still matches a first-name-only or last-name-only query too.
            query = query.Where(c => (c.Name + " " + c.FamilyName).ToLower().Contains(term) || c.Phone.Contains(term) || c.Phone.Contains(phone));
        }

        return Ok(await Page(query.OrderByDescending(c => c.CreatedAt)
            .Select(c => new PlatformAdminCustomerSummaryDto(c.Id, c.Name, c.FamilyName, c.Phone)), page, pageSize));
    }

    [HttpGet("customers/{id}")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> GetCustomer(string id)
    {
        var c = await db.CustomerAccounts.FindAsync(id);
        if (c is null) return NotFound();
        return Ok(new PlatformAdminCustomerDetailDto(c.Id, c.Name, c.FamilyName, c.Phone, c.CreatedAt));
    }

    [HttpGet("customers/{id}/activity")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> GetCustomerActivity(string id)
    {
        var logs = await db.ActivityLogs.Where(a => a.CustomerAccountId == id)
            .OrderByDescending(a => a.CreatedAt).Take(200)
            .Select(ActivityLogDto)
            .ToListAsync();
        return Ok(logs);
    }

    [HttpPost("customers/{id}/impersonate")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> ImpersonateCustomer(string id)
    {
        var c = await db.CustomerAccounts.FindAsync(id);
        if (c is null) return NotFound();

        var name = $"{c.Name} {c.FamilyName}".Trim();
        var token = customerJwt.GenerateImpersonation(c.Id, c.Phone, name, AdminId);
        await LogImpersonation(businessId: null, customerAccountId: c.Id, "ImpersonateCustomer");

        return Ok(new PlatformAdminImpersonateResponse(token));
    }

    // ─── Business owner requests ───────────────────────────────────────────

    // status: "Pending" | "Approved" | "Rejected" | "All" (or omitted) -- omitted or All lists
    // everything, so the dashboard can show the full history; anything else is a 400.
    // ─── Ready pictures ─────────────────────────────────────────────────────
    // Offered to every business for its services, beside the ones drawn in the app.

    [HttpGet("ready-pictures")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> GetReadyPictures() =>
        Ok(await db.ReadyPictures.OrderByDescending(p => p.CreatedAt).Select(p => new ItemGalleryPhotoDto(p.Id, p.Url)).ToListAsync());

    private const int MaxReadyPictures = 300;

    [HttpPost("ready-pictures")]
    [Authorize(Policy = "PlatformAdminOnly")]
    [RequestSizeLimit(ImageUpload.MaxRequestBytes)]
    public async Task<IActionResult> AddReadyPicture(IFormFile? file, [FromServices] IWebHostEnvironment env, [FromServices] UploadScan scan)
    {
        if (await db.ReadyPictures.CountAsync() >= MaxReadyPictures)
            return BadRequest(new { error = $"The gallery can have up to {MaxReadyPictures} pictures" });
        if (await ImageUpload.ValidateAsync(file) is not { } ext)
            return BadRequest(new { error = ImageUpload.Error });
        var (clean, no) = await scan.TakeAsync("the platform admin", file!);
        if (no is not null) return StatusCode(no.Status, new { error = no.Error });

        var dir = Path.Combine(env.ContentRootPath, "wwwroot", "uploads", "ready");
        Directory.CreateDirectory(dir);
        var picture = new ReadyPicture();
        picture.Url = $"/api/uploads/ready/{picture.Id}{ext}";
        await using (var stream = new FileStream(Path.Combine(dir, picture.Id + ext), FileMode.Create))
            await clean.CopyToAsync(stream);
        db.ReadyPictures.Add(picture);
        await db.SaveChangesAsync();
        return StatusCode(201, new ItemGalleryPhotoDto(picture.Id, picture.Url));
    }

    // No longer offered. Services that already use it keep it, so then the file stays.
    [HttpDelete("ready-pictures/{id}")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> DeleteReadyPicture(string id, [FromServices] IWebHostEnvironment env)
    {
        var picture = await db.ReadyPictures.FindAsync(id);
        if (picture is null) return NotFound(new { error = "Picture not found" });
        db.ReadyPictures.Remove(picture);
        await db.SaveChangesAsync();
        if (!await db.Items.AnyAsync(i => i.Photo == picture.Url))
            System.IO.File.Delete(Path.Combine(env.ContentRootPath, "wwwroot", "uploads", "ready", Path.GetFileName(picture.Url)));
        return NoContent();
    }

    [HttpGet("business-owner-requests")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> ListBusinessOwnerRequests([FromQuery] string? status)
    {
        var query = db.BusinessOwnerRequests.AsQueryable();
        // An unknown status listed everything (QA run 7).
        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("All", StringComparison.OrdinalIgnoreCase))
        {
            // One name only: Enum.TryParse also read "Pending,Approved" and numbers (QA run 8).
            if (!Enum.TryParse<BusinessOwnerRequestStatus>(status, ignoreCase: true, out var parsedStatus)
                || !Enum.GetNames<BusinessOwnerRequestStatus>().Contains(status, StringComparer.OrdinalIgnoreCase))
                return BadRequest(new { error = "Invalid status" });
            query = query.Where(r => r.Status == parsedStatus);
        }

        var requests = await query
            .OrderByDescending(r => r.CreatedAt)
            .Take(500)
            .Select(ToDto)
            .ToListAsync();

        return Ok(requests);
    }

    [HttpGet("business-owner-requests/{id}")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> GetBusinessOwnerRequest(string id)
    {
        var dto = await db.BusinessOwnerRequests
            .Where(x => x.Id == id)
            .Select(ToDto)
            .FirstOrDefaultAsync();
        if (dto is null) return NotFound();

        return Ok(dto);
    }

    private static readonly System.Linq.Expressions.Expression<Func<BusinessOwnerRequest, BusinessOwnerRequestDto>> ToDto = r => new BusinessOwnerRequestDto(
        r.Id, r.BusinessName, r.OwnerFirstName, r.OwnerFamilyName, r.Email, r.Phone,
        r.BusinessTypeId, r.BusinessType != null ? r.BusinessType.DisplayNameEn : null,
        r.BusinessDescription, r.SystemNeeds,
        r.Status.ToString(), r.RejectionNote, r.CreatedAt, r.ReviewedAt,
        r.CreatedBusiness != null ? r.CreatedBusiness.Slug : null,
        r.CreatedBusiness != null ? r.CreatedBusiness.Username : null);

    [HttpPost("business-owner-requests/{id}/approve")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> ApproveBusinessOwnerRequest(string id, [FromBody] ApproveBusinessOwnerRequestRequest req)
    {
        var request = await db.BusinessOwnerRequests.FindAsync(id);
        if (request is null) return NotFound();
        if (request.Status != BusinessOwnerRequestStatus.Pending)
            return Conflict(new { error = "This request has already been reviewed." });

        if (!SlugValidator.IsValidFormat(req.Slug))
            return BadRequest(new { error = "Slug must be lowercase letters, numbers and hyphens (3-60 characters)" });
        if (SlugValidator.IsReserved(req.Slug))
            return BadRequest(new { error = "This URL is reserved" });
        if (await db.Businesses.AnyAsync(b => b.Slug == req.Slug))
            return BadRequest(new { error = "URL already taken" });
        // Re-check at approval time too -- the requester's email could have registered a real
        // account through the self-service flow in the time since this request was submitted.
        if (await db.Businesses.AnyAsync(b => b.Email.ToLower() == request.Email.ToLower()))
            return BadRequest(new { error = "This email already has an account." });

        // Username is generated here (never by the client) from the owner's name and made unique
        // against every existing Business.Username, guarded further by the DB unique index.
        var username = await UsernameGenerator.GenerateUniqueAsync(
            request.OwnerFirstName, request.OwnerFamilyName, request.Email,
            candidate => db.Businesses.AnyAsync(b => b.Username == candidate));

        var tempPassword = GenerateTempPassword();
        var business = new Business
        {
            Name = request.BusinessName,
            Email = request.Email,
            Username = username,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(tempPassword),
            Slug = req.Slug,
            TrialEndsAt = DateTime.UtcNow.AddDays(BillingTerms.TrialDays),
            // The admin already vetted this request directly -- no self-service OTP loop needed.
            EmailVerified = true,
            BusinessTypeId = request.BusinessTypeId,
            MustChangePassword = true,
            // What the owner agreed to on the request form.
            TermsAcceptedAt = request.TermsAcceptedAt,
            TermsVersion = request.TermsVersion,
        };
        db.Businesses.Add(business);

        // Same default-schedule seeding as AuthController.Register -- new businesses default to
        // BusinessModel.Appointment, so this always runs today, but stays guarded for when this
        // flow can accept a Showcase business type too.
        if (business.BusinessModel != BusinessModel.Showcase)
        {
            var defaultHours = new[] { 1, 2, 3, 4, 5 }.Select(day => new WorkingHours
            {
                BusinessId = business.Id,
                DayOfWeek = day,
                StartTime = "09:00",
                EndTime = "18:00",
                IsActive = true,
            });
            db.WorkingHours.AddRange(defaultHours);
        }

        // Claimed with the same conditional update reject uses, in one transaction with the new
        // business: approve used to save the status unconditionally, so an approve and a reject sent
        // together both succeeded -- the business was created, the request ended Approved with the
        // rejection note set, and the requester was also emailed the rejection (QA run 4). A
        // racing reject now waits on the row and finds it no longer Pending; a failed insert
        // (duplicate slug or username) rolls the claim back.
        const string alreadyReviewed = "This request was just reviewed by someone else, or the URL was just taken. Reload and try again.";
        var now = DateTime.UtcNow;
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            var claimed = await db.BusinessOwnerRequests
                .Where(r => r.Id == id && r.Status == BusinessOwnerRequestStatus.Pending)
                .ExecuteUpdateAsync(u => u
                    .SetProperty(r => r.Status, BusinessOwnerRequestStatus.Approved)
                    .SetProperty(r => r.ReviewedAt, now)
                    .SetProperty(r => r.ReviewedByPlatformAdminId, AdminId));
            if (claimed == 0)
            {
                db.ChangeTracker.Clear();
                return Conflict(new { error = alreadyReviewed });
            }

            request.Status = BusinessOwnerRequestStatus.Approved;
            request.ReviewedAt = now;
            request.ReviewedByPlatformAdminId = AdminId;
            request.CreatedBusinessId = business.Id;
            try
            {
                await db.SaveChangesAsync();
                await tx.CommitAsync();
            }
            catch (DbUpdateException)
            {
                await tx.RollbackAsync();
                db.ChangeTracker.Clear();
                return Conflict(new { error = alreadyReviewed });
            }
        }

        db.ActivityLogs.Add(new ActivityLog
        {
            BusinessId = business.Id,
            ImpersonatedByPlatformAdminId = AdminId,
            Action = $"{nameof(PlatformAdminController)}.{nameof(ApproveBusinessOwnerRequest)}",
            Description = $"Account created from request by {request.OwnerFirstName} {request.OwnerFamilyName} ({request.Email}), username {username}",
            Method = "POST",
            Path = Request.Path.ToString(),
            StatusCode = 200,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = AdminUserAgent,
        });
        await db.SaveChangesAsync();

        // Silent: the owner-email composer wants to present the generated credentials for the
        // admin to review/edit before anything goes out -- the automatic approval email would
        // otherwise fire immediately and undercut that choice.
        var emailSent = req.Silent ? false : await SendApprovalEmailAsync(request, username, tempPassword);

        // The temp password is still returned even when the email went out, so the admin can send
        // it by hand if delivery failed (bad address, provider limit). Never logged, never stored
        // (only the bcrypt hash is persisted).
        return Ok(new ApproveBusinessOwnerRequestResponse(business.Id, business.Slug, username, tempPassword, emailSent));
    }

    // Best-effort -- a failed send (SMTP hiccup, unverified sending domain, typo'd address) must
    // never fail the approval itself; the admin always still has the credentials in the response.
    private async Task<bool> SendApprovalEmailAsync(BusinessOwnerRequest request, string username, string tempPassword)
    {
        var appUrl = (config["AppUrl"] ?? "").TrimEnd('/');
        var loginUrl = string.IsNullOrEmpty(appUrl) ? $"the {Brand.Name} sign-in page" : $"{appUrl}/admin/login";
        try
        {
            await ownerEmailSender.SendAsync(request.Email, $"Your {Brand.Name} account is ready",
                $"Hi {request.OwnerFirstName},\n\n" +
                $"Your business account for \"{request.BusinessName}\" has been approved.\n\n" +
                $"Sign in: {loginUrl}\n" +
                $"Username: {username}\n" +
                $"Temporary password: {tempPassword}\n\n" +
                "You'll be asked to choose your own password the first time you sign in.\n");
            return true;
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to send approval email for business-owner request {RequestId}", request.Id);
            return false;
        }
    }

    [HttpPost("business-owner-requests/{id}/reject")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> RejectBusinessOwnerRequest(string id, [FromBody] RejectBusinessOwnerRequestRequest req)
    {
        var request = await db.BusinessOwnerRequests.FindAsync(id);
        if (request is null) return NotFound();
        if (request.Status != BusinessOwnerRequestStatus.Pending)
            return Conflict(new { error = "This request has already been reviewed." });

        // Conditional on still being Pending, so a reject racing an approve (or another reject)
        // can't overwrite the decision that landed first.
        var now = DateTime.UtcNow;
        var rejected = await db.BusinessOwnerRequests
            .Where(r => r.Id == id && r.Status == BusinessOwnerRequestStatus.Pending)
            .ExecuteUpdateAsync(u => u
                .SetProperty(r => r.Status, BusinessOwnerRequestStatus.Rejected)
                .SetProperty(r => r.RejectionNote, req.Note)
                .SetProperty(r => r.ReviewedAt, now)
                .SetProperty(r => r.ReviewedByPlatformAdminId, AdminId));
        if (rejected == 0)
            return Conflict(new { error = "This request was just reviewed by someone else. Reload to see it." });

        // No business exists for a rejected request, so this row has no BusinessId -- an audit
        // trail only; the Requests page shows the decision from the request itself.
        db.ActivityLogs.Add(new ActivityLog
        {
            Action = $"{nameof(PlatformAdminController)}.{nameof(RejectBusinessOwnerRequest)}",
            Description = $"Rejected request from {request.OwnerFirstName} {request.OwnerFamilyName} ({request.Email}) for \"{request.BusinessName}\"",
            ImpersonatedByPlatformAdminId = AdminId,
            Method = "POST",
            Path = Request.Path.ToString(),
            StatusCode = 200,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = AdminUserAgent,
        });
        await db.SaveChangesAsync();

        // Tell the requester (QA run 2: a rejection reached nobody). The rejection note is the
        // admin's own and stays internal. Owner-facing, so via Gmail like the credentials email.
        notifications.AddOwnerEmail(request.Email, $"About your {Brand.Name} account request",
            $"Hi {request.OwnerFirstName},\n\n" +
            $"Thank you for your interest in {Brand.Name}. After reviewing your request for \"{request.BusinessName}\", " +
            "we're unable to approve it at this time.\n\n" +
            "If you think this was a mistake or your details have changed, you're welcome to reply to this email.\n",
            $"rejection email for business-owner request {request.Id}");

        return Ok(new { ok = true });
    }

    // ─── Review moderation ──────────────────────────────────────────────────

    [HttpGet("reviews")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public async Task<IActionResult> ListReviews([FromQuery] string? businessId)
    {
        var q = db.Reviews.AsQueryable();
        if (!string.IsNullOrWhiteSpace(businessId))
            q = q.Where(r => r.BusinessId == businessId);

        var rows = await q
            .OrderByDescending(r => r.CreatedAt)
            .Take(200)
            .Select(r => new
            {
                r.Id, r.Rating, r.Comment, r.CreatedAt, r.UpdatedAt, r.IsHidden, r.OwnerReply, r.OwnerRepliedAt,
                r.CustomerAccount.Name, r.CustomerAccount.FamilyName,
                ItemName = r.Appointment.Item.NameEn,
            })
            .ToListAsync();

        var dtos = rows.Select(r => new AdminReviewDto(
            r.Id, r.Rating, r.Comment, $"{r.Name} {r.FamilyName}".Trim(), r.ItemName,
            r.CreatedAt, r.UpdatedAt, r.IsHidden, r.OwnerReply, r.OwnerRepliedAt));

        return Ok(dtos);
    }

    [HttpPost("reviews/{id}/hide")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public Task<IActionResult> HideReview(string id) => SetReviewHidden(id, true);

    [HttpPost("reviews/{id}/unhide")]
    [Authorize(Policy = "PlatformAdminOnly")]
    public Task<IActionResult> UnhideReview(string id) => SetReviewHidden(id, false);

    private async Task<IActionResult> SetReviewHidden(string id, bool hidden)
    {
        var review = await db.Reviews.FindAsync(id);
        if (review is null) return NotFound();

        // Only an actual change is logged: hiding an already-hidden review wrote another audit row
        // (QA run 4). Conditional, so two clicks at once log once.
        if (await db.Reviews.Where(r => r.Id == id && r.IsHidden != hidden).ExecuteUpdateAsync(u => u.SetProperty(r => r.IsHidden, hidden)) == 0)
            return Ok(new { review.Id, IsHidden = hidden });
        review.IsHidden = hidden;
        db.Entry(review).Property(r => r.IsHidden).IsModified = false;
        // Moderation was the one admin write with no trace in the activity log (QA run 3).
        db.ActivityLogs.Add(new ActivityLog
        {
            BusinessId = review.BusinessId,
            ImpersonatedByPlatformAdminId = AdminId,
            Action = $"{nameof(PlatformAdminController)}.{(hidden ? "HideReview" : "UnhideReview")}",
            Description = $"{(hidden ? "Hid" : "Unhid")} a {review.Rating}★ review",
            Method = "POST",
            Path = Request.Path.ToString(),
            StatusCode = 200,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = AdminUserAgent,
        });
        await db.SaveChangesAsync();
        await reviews.RecomputeAggregate(review.BusinessId);

        return Ok(new { review.Id, review.IsHidden });
    }

    // 12 characters from an alphabet that excludes visually-ambiguous characters (0/O, 1/l/I) --
    // this is read once by a human off a screen and typed/pasted elsewhere, not entered
    // programmatically, so ambiguity costs real support friction.
    private static string GenerateTempPassword()
    {
        const string alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
        var bytes = RandomNumberGenerator.GetBytes(12);
        return new string(bytes.Select(b => alphabet[b % alphabet.Length]).ToArray());
    }

    // The device for the admin's own activity rows (they showed "Device: —", QA run 3).
    private string? AdminUserAgent => Request.Headers.UserAgent.ToString() is { Length: > 0 } ua ? ua : null;

    private async Task LogImpersonation(string? businessId, string? customerAccountId, string action)
    {
        db.ActivityLogs.Add(new ActivityLog
        {
            BusinessId = businessId,
            CustomerAccountId = customerAccountId,
            ImpersonatedByPlatformAdminId = AdminId,
            Action = $"{nameof(PlatformAdminController)}.{action}",
            Description = "Impersonation started by platform admin",
            Method = "POST",
            Path = Request.Path.ToString(),
            StatusCode = 200,
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(),
            UserAgent = AdminUserAgent,
        });
        await db.SaveChangesAsync();
    }
}
