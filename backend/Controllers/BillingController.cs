using BarberSaas.Api.Data;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace BarberSaas.Api.Controllers;

[ApiController]
[Route("api/billing")]
public class BillingController(AppDbContext db, IConfiguration config, BillingTerms terms, ICardcomService cardcom, ILogger<BillingController> logger) : ControllerBase
{
    private string BusinessId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    [HttpPost("checkout-session")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> CreateCheckoutSession()
    {
        if (!terms.On(DateTime.UtcNow))
            return StatusCode(503, new { error = "Payments are not yet configured. Please contact support." });

        var business = await db.Businesses.FindAsync(BusinessId);
        if (business is null) return NotFound();
        // A second tab or a second press must not pay for the same month again.
        if (business.SubscriptionStatus == SubStatus.ACTIVE && business.CardcomToken is not null)
            return Conflict(new { error = "Your subscription is already active." });

        var appUrl = config["AppUrl"] ?? "";
        var backendUrl = config["BackendUrl"] ?? "";

        var result = await cardcom.CreateLowProfileAsync(new CardcomLowProfileCreateParams(
            Amount: terms.MonthlyAmount,
            ProductName: SubscriptionCharges.ProductName,
            SuccessRedirectUrl: $"{appUrl}/admin/settings?billing=success",
            FailedRedirectUrl: $"{appUrl}/admin/settings?billing=cancelled",
            WebHookUrl: $"{backendUrl}/api/billing/webhook",
            ReturnValue: business.Id,
            PayerName: business.Name,
            PayerEmail: business.Email));

        if (result.ResponseCode != 0 || string.IsNullOrEmpty(result.Url))
        {
            logger.LogError("Cardcom LowProfile/Create failed: {Code} {Description}", result.ResponseCode, result.Description);
            return StatusCode(502, new { error = "Could not start checkout. Please try again." });
        }

        return Ok(new { url = result.Url });
    }

    // No more charges; the business works until the end of the month it paid for
    // (SubscriptionCharges ends it then). Works even while payments are switched off.
    [HttpPost("cancel")]
    [Authorize(Policy = "BusinessOnly")]
    public async Task<IActionResult> Cancel()
    {
        var business = await db.Businesses.FindAsync(BusinessId);
        if (business is null) return NotFound();
        if (business.CardcomToken is null)
            return BadRequest(new { error = "There is no monthly payment to cancel." });
        business.CardcomToken = null;
        await db.SaveChangesAsync();
        return Ok(new { endsAt = business.CardcomNextChargeAt });
    }

    [HttpPost("webhook")]
    public async Task<IActionResult> Webhook()
    {
        if (!terms.On(DateTime.UtcNow))
            return StatusCode(503, new { error = "Webhook is not yet configured." });

        // Cardcom's webhook isn't HMAC-signed like Stripe's, so the inbound POST is treated purely
        // as a trigger ("something happened for this LowProfileId") -- exact delivery shape
        // (query string vs. form field) is a best guess, checked both ways below. The handler
        // never acts on fields taken directly from this request; it re-fetches the verified
        // result from Cardcom server-to-server before mutating any billing state.
        var lowProfileId = Request.Query["LowProfileId"].FirstOrDefault()
            // Form only for a form body: Request.Form throws on any other content type (QA run 7).
            ?? await FormLowProfileId();
        if (string.IsNullOrEmpty(lowProfileId))
        {
            logger.LogWarning("Cardcom webhook received without a LowProfileId");
            return Ok(); // ack anyway -- nothing we can look up
        }

        var verified = await cardcom.GetLowProfileResultAsync(lowProfileId);
        if (verified.ResponseCode != 0 || string.IsNullOrEmpty(verified.ReturnValue))
        {
            logger.LogWarning("Cardcom LowProfile {Id} verification failed or had no ReturnValue: {Code} {Description}",
                lowProfileId, verified.ResponseCode, verified.Description);
            return Ok();
        }

        var business = await db.Businesses.FindAsync(verified.ReturnValue);
        if (business is null) return Ok();

        // Idempotency: ignore a duplicate webhook delivery for a LowProfileId already processed.
        if (business.CardcomLastLowProfileId == lowProfileId) return Ok();

        if (!string.IsNullOrEmpty(verified.CardToken))
        {
            business.CardcomToken = verified.CardToken;
            business.SubscriptionStatus = SubStatus.ACTIVE;
            // The new month starts after any time already paid for: the rest of a cancelled month, or
            // days paid to the platform admin directly (whose date would otherwise show as ended).
            var from = DateTime.UtcNow;
            if (business.CardcomNextChargeAt > from) from = business.CardcomNextChargeAt.Value;
            if (business.PaidUntil?.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc) is { } paid && paid > from) from = paid;
            business.CardcomNextChargeAt = from.AddMonths(1);
            business.PaidUntil = null;
        }
        business.CardcomLastLowProfileId = lowProfileId;
        await db.SaveChangesAsync();

        return Ok();
    }

    // A malformed form body (a broken multipart boundary) threw out of ReadFormAsync as a 500 (QA run 8).
    private async Task<string?> FormLowProfileId()
    {
        if (!Request.HasFormContentType) return null;
        try { return (await Request.ReadFormAsync())["LowProfileId"].FirstOrDefault(); }
        catch (Exception ex) when (ex is InvalidDataException or IOException or BadHttpRequestException) { return null; }
    }
}
