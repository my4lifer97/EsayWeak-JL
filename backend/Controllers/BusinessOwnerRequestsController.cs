using System.Text.RegularExpressions;
using BarberSaas.Api.Data;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

// Public submission side of the admin-approved onboarding flow -- see PlatformAdminController's
// approve/reject actions for the review side.
[ApiController]
public class BusinessOwnerRequestsController(
    AppDbContext db, IEmailSender emailSender, IOwnerEmailSender ownerEmailSender,
    IConfiguration config, IWebHostEnvironment env, ILogger<BusinessOwnerRequestsController> logger) : ControllerBase
{
    // Same limits as AuthController's self-service email verification.
    private const int EmailOtpCooldownSeconds = 45;
    private const int EmailOtpMaxPerHour = 5;
    private const int EmailOtpMaxAttempts = 5;
    private const int EmailOtpExpiryMinutes = 10;

    [HttpGet("api/business-types")]
    public async Task<IActionResult> ListBusinessTypes()
    {
        var types = await db.BusinessTypeDefinitions
            .Where(t => t.IsActive)
            .OrderBy(t => t.DisplayNameEn)
            .Select(t => new BusinessTypeDto(t.Id, t.Key, t.DisplayNameEn, t.DisplayNameAr, t.DisplayNameHe))
            .ToListAsync();
        return Ok(types);
    }

    // First name / family name: letters of any language (plus space, hyphen, apostrophe, dot and the Hebrew geresh).
    // The username takes only the English ones -- see UsernameGenerator.
    private static readonly Regex PersonNameRegex = new(@"\A\p{L}[\p{L}\p{M} .'’׳״\u200C\u200D-]{0,99}\z", RegexOptions.Compiled);

    // Proves the requester actually controls the email address before their request ever reaches
    // the admin's review queue -- sent via the admin's own Gmail (IOwnerEmailSender), same as the
    // platform-admin panel's owner-email composer, so it visibly comes from a real account rather
    // than a generic no-reply address.
    [HttpPost("api/business-owner-requests/send-email-code")]
    public async Task<IActionResult> SendEmailCode([FromBody] SendBusinessOwnerRequestEmailCodeRequest req, [FromServices] RequestQuota quota)
    {
        var email = EmailAddress.Normalize(req.Email);
        // The full check, not just an "@": a line break in the address went on into the email's
        // To: header, so anyone could add their own headers and text (QA run 7).
        if (!EmailAddress.IsValid(email))
            return BadRequest(new { error = "Invalid email" });
        if (quota.RefuseIfOver(HttpContext, "owner-request-code", quota.EmailCodesPerIpPerHour) is { } refused) return refused;

        var since = DateTime.UtcNow.AddHours(-1);
        var recent = await db.BusinessOwnerRequestEmailOtps
            .Where(o => o.Email == email && o.CreatedAt > since)
            .OrderByDescending(o => o.CreatedAt)
            .ToListAsync();

        var last = recent.FirstOrDefault();
        if (last is not null && (DateTime.UtcNow - last.CreatedAt).TotalSeconds < EmailOtpCooldownSeconds)
            return StatusCode(429, new { error = "Please wait before requesting another code" });
        if (recent.Count >= EmailOtpMaxPerHour)
            return StatusCode(429, new { error = "Too many requests. Try again later" });

        var code = System.Security.Cryptography.RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
        var otpRow = new BusinessOwnerRequestEmailOtp
        {
            Email = email,
            CodeHash = BCrypt.Net.BCrypt.HashPassword(code),
            ExpiresAt = DateTime.UtcNow.AddMinutes(EmailOtpExpiryMinutes),
        };
        db.BusinessOwnerRequestEmailOtps.Add(otpRow);
        await db.SaveChangesAsync();

        try
        {
            await ownerEmailSender.SendAsync(email, $"Verify your email for {Brand.Name}",
                $"Your verification code is {code}. It expires in {EmailOtpExpiryMinutes} minutes.\n\nEnter it on the account request form to continue.");
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to send business-owner-request email verification code to {Email}", email);
            // The code never reached them, so it mustn't count toward the cooldown/hourly cap.
            db.BusinessOwnerRequestEmailOtps.Remove(otpRow);
            await db.SaveChangesAsync();
            return StatusCode(502, new { error = "Could not send the verification email. Please try again shortly." });
        }

        string? devCode = env.IsDevelopment() ? code : null;
        return Ok(new { devCode });
    }

    [HttpPost("api/business-owner-requests")]
    public async Task<IActionResult> Create([FromBody] CreateBusinessOwnerRequestRequest req)
    {
        var firstName = TextClean.Name(req.OwnerFirstName ?? "");
        var familyName = TextClean.Name(req.OwnerFamilyName ?? "");

        // Cleaned like a self-service sign-up's name: line breaks went on into Business.Name and an
        // email subject (QA run 11).
        var businessName = TextClean.Name(req.BusinessName ?? "");
        if (businessName.Length == 0)
            return BadRequest(new { error = "Business name is required" });
        if (string.IsNullOrWhiteSpace(firstName) || string.IsNullOrWhiteSpace(familyName))
            return BadRequest(new { error = "First name and family name are required" });
        if (!PersonNameRegex.IsMatch(firstName) || !PersonNameRegex.IsMatch(familyName))
            return BadRequest(new { error = "First name and family name can only have letters" });
        var email = EmailAddress.Normalize(req.Email);
        // The full check, not just an "@": a line break in the address went on into the email's
        // To: header, so anyone could add their own headers and text (QA run 7).
        if (!EmailAddress.IsValid(email))
            return BadRequest(new { error = "Invalid email" });
        if (string.IsNullOrWhiteSpace(req.Phone))
            return BadRequest(new { error = "Phone is required" });
        // Digit count only (not a full E.164 check) -- catches an obviously-truncated or junk
        // entry ("12", "0") without rejecting real numbers in whatever local format someone types.
        // Only what a phone number is written with: "abcdefghij1234567 DROP" was stored (QA run 11).
        var phoneDigits = Regex.Replace(Digits.ToAscii(req.Phone), @"[^0-9]", "");
        if (phoneDigits.Length < 7 || phoneDigits.Length > 15 || Regex.IsMatch(Digits.ToAscii(req.Phone.Trim()), @"[^0-9+\-().\s]"))
            return BadRequest(new { error = "Please enter a valid phone number" });
        if (string.IsNullOrWhiteSpace(req.BusinessTypeId))
            return BadRequest(new { error = "Business type is required" });
        // The form's checkbox alone didn't stop a script or an old client (QA run 11).
        if (!req.AcceptedTerms)
            return BadRequest(new { error = LegalTerms.NotAcceptedError });
        // Non-nullable string params would otherwise trigger [ApiController]'s automatic
        // ModelState validation (a generic ValidationProblemDetails body, no "error" field the
        // frontend knows to show) if this field is ever missing -- e.g. a stale client-side bundle
        // from before this verification step existed, still submitting the old request shape.
        // An explicit check here gives a message the frontend can actually surface.
        if (string.IsNullOrWhiteSpace(req.Code))
            return BadRequest(new { error = "Please verify your email address first." });

        var businessType = await db.BusinessTypeDefinitions
            .FirstOrDefaultAsync(t => t.Id == req.BusinessTypeId && t.IsActive);
        if (businessType is null)
            return BadRequest(new { error = "Invalid business type" });

        if (await db.Businesses.AnyAsync(b => b.Email.ToLower() == email))
            return BadRequest(new { error = "This email already has an account. Try logging in instead." });

        if (await db.BusinessOwnerRequests.AnyAsync(r => r.Email.ToLower() == email && r.Status == BusinessOwnerRequestStatus.Pending))
            return Conflict(new { error = "A request from this email is already pending review." });

        // The request only ever reaches the admin once the requester has proven they control this
        // email -- see SendEmailCode above.
        var otp = await db.BusinessOwnerRequestEmailOtps
            .Where(o => o.Email == email && !o.Consumed && o.ExpiresAt > DateTime.UtcNow && o.Attempts < EmailOtpMaxAttempts)
            .OrderByDescending(o => o.CreatedAt)
            .FirstOrDefaultAsync();
        // Each guess takes an attempt in one conditional update before the check, and the code is
        // used up the same way: parallel guesses all read the count before any of them saved it
        // (QA run 7).
        var tookAttempt = otp is not null && await db.BusinessOwnerRequestEmailOtps
            .Where(o => o.Id == otp.Id && o.Attempts < EmailOtpMaxAttempts)
            .ExecuteUpdateAsync(s => s.SetProperty(o => o.Attempts, o => o.Attempts + 1)) == 1;
        if (!tookAttempt || !BCrypt.Net.BCrypt.Verify(req.Code ?? "", otp!.CodeHash)
            || await db.BusinessOwnerRequestEmailOtps.Where(o => o.Id == otp.Id && !o.Consumed)
                .ExecuteUpdateAsync(s => s.SetProperty(o => o.Consumed, true)) == 0)
            return BadRequest(new { error = "Invalid or expired verification code" });

        var request = new BusinessOwnerRequest
        {
            BusinessName = businessName,
            OwnerFirstName = firstName,
            OwnerFamilyName = familyName,
            Email = email,
            Phone = req.Phone.Trim(),
            BusinessTypeId = businessType.Id,
            BusinessDescription = TextClean.Note(req.BusinessDescription),
            SystemNeeds = TextClean.Note(req.SystemNeeds),
            TermsAcceptedAt = DateTime.UtcNow,
            TermsVersion = LegalTerms.Version,
        };
        db.BusinessOwnerRequests.Add(request);
        await db.SaveChangesAsync();

        await NotifyAdminAsync(request, businessType);

        return StatusCode(201, new { request.Id });
    }

    // Best-effort only -- this already works today without a verified Resend domain, since
    // Resend's unverified tier can still deliver to the account owner's own address. A failure
    // here must never fail the request submission itself; the admin can still see pending
    // requests in the platform-admin panel regardless.
    private async Task NotifyAdminAsync(BusinessOwnerRequest request, BusinessTypeDefinition? businessType)
    {
        var adminEmail = config["Platform:AdminNotificationEmail"];
        if (string.IsNullOrWhiteSpace(adminEmail)) return;

        try
        {
            var typeLabel = businessType?.DisplayNameEn ?? "(not specified)";
            await emailSender.SendAsync(adminEmail, "New business account request",
                $"Business name: {request.BusinessName}\n" +
                $"Owner: {request.OwnerFirstName} {request.OwnerFamilyName}\n" +
                $"Email: {request.Email}\n" +
                $"Phone: {request.Phone}\n" +
                $"Business type: {typeLabel}\n\n" +
                "Review it in the platform-admin panel under Business requests.");
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to send business-owner-request admin notification for request {RequestId}", request.Id);
        }
    }
}
