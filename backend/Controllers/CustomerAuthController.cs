using BarberSaas.Api.Data;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

// Two ways for a customer session to start: redeeming the opaque booking-link token the WhatsApp
// bot sent them (see WhatsAppController + WhatsAppBookingTokenService), or a direct phone+OTP
// login below -- both just mint the same kind of CustomerAccount-backed JWT via CustomerJwtService,
// so Follow/Waitlist/Review and everything else keyed off CustomerAccountId don't care which path
// was used. Phone+OTP exists mainly so a future native mobile app (which can't rely on "the
// customer already messaged us on WhatsApp") has a normal sign-in of its own.
[ApiController]
[Route("api/customer/auth")]
public class CustomerAuthController(AppDbContext db, CustomerJwtService jwt, WhatsAppBookingTokenService bookingTokens, IOtpSender otpSender, IWhatsAppSender whatsApp, IWebHostEnvironment env, IConfiguration config, ILogger<CustomerAuthController> log) : ControllerBase
{
    private const int OtpCooldownSeconds = 45;
    private const int OtpMaxPerHour = 5;
    private const int OtpMaxAttempts = 5;
    private const int OtpExpiryMinutes = 10;

    // Fixed phone/code pair that always succeeds without sending a real SMS -- needed for app
    // store reviewer logins once the mobile app exists (a reviewer can't receive a real SMS to an
    // unknown number). Off unless both CustomerAuth:ReviewerPhone and ReviewerCode are set (QA
    // run 2: a hard-coded 0501234567 / 123456 let anyone into that account in production).
    private string? ReviewerPhone =>
        string.IsNullOrWhiteSpace(config["CustomerAuth:ReviewerPhone"]) || string.IsNullOrWhiteSpace(config["CustomerAuth:ReviewerCode"])
            ? null
            : PhoneNormalizer.Normalize(config["CustomerAuth:ReviewerPhone"]!);

    [HttpPost("otp")]
    public async Task<IActionResult> RequestOtp([FromBody] RequestCustomerOtpRequest req, [FromServices] RequestQuota quota)
    {
        if (string.IsNullOrWhiteSpace(req.Phone))
            return BadRequest(new { error = "Phone is required" });
        if (!PhoneNormalizer.IsValid(req.Phone))
            return BadRequest(new { error = "Please enter a valid phone number" });
        var phone = PhoneNormalizer.Normalize(req.Phone);
        var since = DateTime.UtcNow.AddHours(-1);

        var recent = await db.CustomerOtps
            .Where(o => o.Phone == phone && o.CreatedAt > since)
            .OrderByDescending(o => o.CreatedAt)
            .ToListAsync();

        var last = recent.FirstOrDefault();
        if (last is not null && (DateTime.UtcNow - last.CreatedAt).TotalSeconds < OtpCooldownSeconds)
            return StatusCode(429, new { error = "Please wait before requesting another code" });

        if (recent.Count >= OtpMaxPerHour)
            return StatusCode(429, new { error = "Too many requests. Try again later" });
        // Per IP too, not only per phone: each SMS costs money (QA run 6). After the per-phone
        // checks, so a "please wait" doesn't use up the IP's quota (QA run 7).
        if (quota.RefuseIfOver(HttpContext, "otp", quota.OtpPerIpPerHour) is { } refused) return refused;

        // Where the code goes. WhatsApp, through the bot of the business the customer came from
        // (or CustomerAuth:OtpBusinessSlug, one business whose bot also serves the general login),
        // since no SMS number exists. SMS only when Twilio:FromNumber is set.
        var sender = await OtpBusinessAsync(req.BusinessSlug);
        var smsConfigured = !string.IsNullOrEmpty(config["Twilio:FromNumber"]);
        if (sender is null && !smsConfigured && !env.IsDevelopment())
            return BadRequest(new { error = "To sign in, open the login from your business's page", code = "no_business" });

        var isNew = !await db.CustomerAccounts.AnyAsync(a => a.Phone == phone);

        var isReviewer = phone == ReviewerPhone;
        var code = isReviewer
            ? config["CustomerAuth:ReviewerCode"]!
            : System.Security.Cryptography.RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
        var otp = new CustomerOtp
        {
            Phone = phone,
            CodeHash = BCrypt.Net.BCrypt.HashPassword(code),
            ExpiresAt = DateTime.UtcNow.AddMinutes(OtpExpiryMinutes),
        };
        db.CustomerOtps.Add(otp);
        await db.SaveChangesAsync();

        // The reviewer phone always gets the fixed ReviewerCode -- sending it a real message on
        // every request would reach a real phone number that has nothing to do with app review.
        var channel = sender is not null ? "whatsapp" : "sms";
        if (!isReviewer)
        {
            try
            {
                if (sender is not null)
                {
                    var lang = Request.Headers["X-Lang"].ToString().ToUpperInvariant();
                    if (lang is not ("EN" or "AR" or "HE")) lang = sender.Language.ToString();
                    var text = I18nService.T(lang, "whatsapp.loginCode", new()
                    {
                        ["businessName"] = sender.Name,
                        ["code"] = code,
                        ["minutes"] = OtpExpiryMinutes.ToString(),
                    });
                    await whatsApp.SendAsync(sender, phone, text);
                }
                else
                    await otpSender.SendAsync(phone, code);
            }
            catch (Exception ex) when (!env.IsDevelopment())
            {
                // Bot not linked or bridge down. The code was never delivered, so drop it: the
                // customer can try again at once instead of waiting out the cooldown for nothing.
                log.LogWarning(ex, "Login code send failed via {Channel} for business {BusinessId}", channel, sender?.Id);
                db.CustomerOtps.Remove(otp);
                await db.SaveChangesAsync();
                return StatusCode(503, new { error = "Could not send the code right now. Try again in a few minutes" });
            }
            catch (Exception ex)
            {
                // Local dev usually has no linked bot; the code is shown on screen (devOtp) anyway.
                log.LogWarning(ex, "Login code send failed (dev, ignored)");
            }
        }

        string? devOtp = env.IsDevelopment() ? code : null;
        return Ok(new { isNewCustomer = isNew, devOtp, channel, businessName = sender?.Name });
    }

    // The business whose WhatsApp bot sends the login code: the one named in the request, else
    // the configured fallback. A disabled business sends nothing.
    private async Task<Business?> OtpBusinessAsync(string? slug)
    {
        foreach (var candidate in new[] { slug, config["CustomerAuth:OtpBusinessSlug"] })
        {
            if (string.IsNullOrWhiteSpace(candidate)) continue;
            var s = candidate.Trim().ToLowerInvariant();
            var business = await db.Businesses.FirstOrDefaultAsync(b => b.Slug == s && !b.IsDisabled);
            if (business is not null) return business;
        }
        return null;
    }

    [HttpPost("verify")]
    public async Task<IActionResult> VerifyOtp([FromBody] VerifyCustomerOtpRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.Phone) || string.IsNullOrWhiteSpace(req.Otp))
            return BadRequest(new { error = "Phone and code are required" });

        var phone = PhoneNormalizer.Normalize(req.Phone);

        var entry = await db.CustomerOtps
            .Where(o => o.Phone == phone && !o.Consumed && o.ExpiresAt > DateTime.UtcNow && o.Attempts < OtpMaxAttempts)
            .OrderByDescending(o => o.CreatedAt)
            .FirstOrDefaultAsync();

        if (entry is null || !BCrypt.Net.BCrypt.Verify(req.Otp, entry.CodeHash))
        {
            if (entry is not null)
            {
                entry.Attempts++;
                await db.SaveChangesAsync();
            }
            return BadRequest(new { error = "Invalid or expired code" });
        }

        var account = await db.CustomerAccounts.FirstOrDefaultAsync(a => a.Phone == phone);
        // Cleaned before the code is used up: a NUL in the name failed the save after the code was
        // already consumed, so the customer had to ask for a new one (QA run 6).
        // TextClean also drops zero-width and direction characters (QA run 9).
        var name = req.Name is null ? null : TextClean.Name(req.Name);
        var familyName = req.FamilyName is null ? null : TextClean.Name(req.FamilyName);
        if (account is null && (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(familyName)))
            return BadRequest(new { error = "Name and family name required for new customers" });

        // Claim the code in one conditional UPDATE: two requests with the same code at the same
        // moment both pass the check above, but only one of them flips Consumed (QA run 2).
        var claimed = await db.CustomerOtps
            .Where(o => o.Id == entry.Id && !o.Consumed)
            .ExecuteUpdateAsync(s => s.SetProperty(o => o.Consumed, true));
        if (claimed == 0)
            return BadRequest(new { error = "Invalid or expired code" });

        account ??= await CreateAccountAsync(new CustomerAccount { Phone = phone, Name = name!, FamilyName = familyName! });

        await db.SaveChangesAsync();

        await db.Customers
            .Where(c => c.Phone == phone && c.CustomerAccountId == null)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.CustomerAccountId, account.Id));

        var token = jwt.Generate(account.Id, account.Phone, $"{account.Name} {account.FamilyName}".Trim());
        return Ok(new
        {
            token,
            customerId = account.Id,
            name = account.Name,
            familyName = account.FamilyName,
            phone = account.Phone,
        });
    }

    [HttpPost("whatsapp")]
    public async Task<IActionResult> LoginWithWhatsApp([FromBody] WhatsAppLoginRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.Token))
            return BadRequest(new { error = "Token is required" });

        // Errors carry the chat language too (null for a token we never issued), so the landing
        // page doesn't fall back to Hebrew for an English or Arabic chat.
        var tokenRow = await bookingTokens.TryResolveAsync(req.Token);
        if (tokenRow is null)
            return BadRequest(new { error = "This link has expired or is invalid", language = await bookingTokens.FindLanguageAsync(req.Token) });

        var business = await db.Businesses.Where(b => b.Id == tokenRow.BusinessId).Select(b => new { b.Slug }).FirstOrDefaultAsync();
        // Items are soft-deleted (IsActive = false), never hard-deleted -- so this also covers
        // the business deactivating the item after the WhatsApp link was already sent.
        var item = await db.Items.Where(s => s.Id == tokenRow.ItemId && s.IsActive).Select(s => new { s.Id }).FirstOrDefaultAsync();
        if (business is null || item is null)
            return NotFound(new { error = "This business or item is no longer available", language = tokenRow.Language });

        var phone = PhoneNormalizer.Normalize(tokenRow.Phone);
        var account = await db.CustomerAccounts.FirstOrDefaultAsync(a => a.Phone == phone);
        if (account is null)
        {
            var (name, familyName) = SplitProfileName(tokenRow.ProfileName);
            account = await CreateAccountAsync(new CustomerAccount { Phone = phone, Name = name, FamilyName = familyName });
        }

        await db.Customers
            .Where(c => c.Phone == phone && c.CustomerAccountId == null)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.CustomerAccountId, account.Id));

        // A correction the customer typed into a previous booking with THIS business
        // (BookingController.BookAppointment always saves whatever's submitted) is what should
        // come back here -- not the account's own Name/FamilyName, which is only ever auto-filled
        // from a WhatsApp profile name once, on the account's first-ever creation, and never
        // updated after that. Falls back to the account's name when there's no booking history
        // with this business yet (a true first-time-with-this-business customer).
        var existingCustomer = await db.Customers
            .Where(c => c.BusinessId == tokenRow.BusinessId && c.Phone == phone)
            .Select(c => new { c.Name, c.FamilyName })
            .FirstOrDefaultAsync();
        var displayName = existingCustomer?.Name ?? account.Name;
        var displayFamilyName = existingCustomer?.FamilyName ?? account.FamilyName;

        var token = jwt.Generate(account.Id, account.Phone, $"{displayName} {displayFamilyName}".Trim());
        return Ok(new
        {
            token,
            customerId = account.Id,
            name = displayName,
            familyName = displayFamilyName,
            phone = account.Phone,
            businessSlug = business.Slug,
            itemId = item.Id,
            language = tokenRow.Language,
        });
    }

    // Phone is unique, so two logins for a new phone at the same moment (the same link opened
    // twice, React StrictMode's double effect in dev) both try to insert it; the loser used to 500
    // (QA run 4). Same idea as FollowService.EnsureFollowed: take the row that won.
    private async Task<CustomerAccount> CreateAccountAsync(CustomerAccount account)
    {
        db.CustomerAccounts.Add(account);
        try
        {
            await db.SaveChangesAsync();
            return account;
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
            var winner = await db.CustomerAccounts.FirstOrDefaultAsync(a => a.Phone == account.Phone);
            if (winner is null) throw;
            return winner;
        }
    }

    // WhatsApp only exposes a single display name, not separate given/family names -- best-effort
    // split on the first space. Falls back to a generic name (never blocks login) when the
    // customer has no WhatsApp profile name set; they can still correct it in the booking form.
    private static (string Name, string FamilyName) SplitProfileName(string? profileName)
    {
        var cleaned = profileName is null ? "" : TextClean.Name(profileName);
        if (cleaned.Length == 0)
            return ("Customer", "");
        var parts = cleaned.Split(' ', 2);
        return parts.Length == 2 ? (parts[0], parts[1]) : (parts[0], "");
    }
}

public record WhatsAppLoginRequest(string Token);
public record RequestCustomerOtpRequest(string Phone, string? BusinessSlug = null);
public record VerifyCustomerOtpRequest(string Phone, string Otp, string? Name, string? FamilyName);
