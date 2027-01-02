using BarberSaas.Api.Data;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using System.Text.Json;

namespace BarberSaas.Api.Controllers;

[ApiController]
[Route("api/admin")]
[Authorize(Policy = "BusinessOnly")]
public class AdminController(
    AppDbContext db, IWebHostEnvironment env, AvailabilityService availability,
    WaitlistService waitlist, AppointmentCancellationService cancellationService,
    CustomerNotifier customerNotifier, SchedulePresetService schedulePresets, UploadScan scan,
    BillingTerms billingTerms) : ControllerBase
{
    private string BusinessId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;


    private static ItemDto ToItemDto(Item s) => new(
        s.Id, s.BusinessId, s.NameEn, s.NameAr, s.NameHe, s.DurationMinutes, s.Price, s.IsActive,
        s.PhotoMode.ToString(), s.IsBookable, s.GalleryPhotos.Select(p => new ItemGalleryPhotoDto(p.Id, p.Url)).ToList(), s.Photo);

    // ─── Settings ───────────────────────────────────────────────────────────

    [HttpGet("settings")]
    public async Task<IActionResult> GetSettings()
    {
        var b = await db.Businesses.FindAsync(BusinessId);
        if (b is null) return NotFound();
        var owner = await db.BusinessOwnerRequests.Where(r => r.CreatedBusinessId == b.Id)
            .Select(r => new { r.OwnerFirstName, r.OwnerFamilyName }).FirstOrDefaultAsync();
        return Ok(new SettingsDto(
            b.Id, b.Name, b.Email, b.Slug, b.Phone,
            b.Description, b.Logo, b.Language.ToString(), b.WhatsAppNumber,
            billingTerms.TrialEndsAt(b), b.SubscriptionStatus.ToString(), b.PaidUntil,
            b.MaxBookingsPerDay, b.MaxBookingsPerWeek, b.WaitlistEnabled, b.RequireApprovalOnCustomerCancel,
            b.ChatbotEnabled,
            b.ChatbotWelcomeMessageEn, b.ChatbotWelcomeMessageAr, b.ChatbotWelcomeMessageHe,
            b.ChatbotConfirmationMessageEn, b.ChatbotConfirmationMessageAr, b.ChatbotConfirmationMessageHe,
            b.ChatbotFinalMessageEn, b.ChatbotFinalMessageAr, b.ChatbotFinalMessageHe,
            b.ChatbotDefaultLanguage?.ToString(),
            b.ChatbotInquiryEnabled, b.InquiryNotifyViaWhatsApp, b.InquiryWhatsAppNumber,
            b.InquiryNotifyViaEmail, b.InquiryEmail,
            b.City, b.AddressLine, b.MapUrl, b.IsListed,
            b.CancelApprovalNotifyViaWhatsApp, b.CancelApprovalWhatsAppNumber,
            b.CancelApprovalNotifyViaEmail, b.CancelApprovalEmail, b.Email,
            b.Instagram, b.PublicWhatsApp, b.Latitude, b.Longitude, !b.CommentsOff,
            OwnerFirstName: owner?.OwnerFirstName, OwnerFamilyName: owner?.OwnerFamilyName, CoverPhoto: b.CoverPhoto,
            CancelHoursBefore: b.CancelHoursBefore, Billing: BillingOf(b)));
    }

    private BillingDto? BillingOf(Business b)
    {
        var now = DateTime.UtcNow;
        if (!billingTerms.On(now)) return null;
        var at = b.SubscriptionStatus == SubStatus.ACTIVE ? b.CardcomNextChargeAt : null;
        var paying = at is not null && b.CardcomToken is not null;
        // Due a moment ago is normal: the charges run once a day.
        var failed = paying && at < now.AddDays(-1);
        return new(billingTerms.MonthlyAmount, paying ? at : null,
            failed ? at!.Value.AddDays(billingTerms.GraceDays) : paying ? null : at, failed);
    }

    [HttpPost("settings/logo")]
    [RequestSizeLimit(ImageUpload.MaxRequestBytes)]
    public async Task<IActionResult> UploadLogo(IFormFile? file)
    {
        var b = await db.Businesses.FindAsync(BusinessId);
        if (b is null) return NotFound();

        if (await ImageUpload.ValidateAsync(file) is not { } ext)
            return BadRequest(new { error = ImageUpload.Error });
        var (clean, no) = await scan.TakeAsync($"business {BusinessId}", file!);
        if (no is not null) return StatusCode(no.Status, new { error = no.Error });

        var uploadsDir = Path.Combine(env.ContentRootPath, "wwwroot", "uploads", "logos");
        Directory.CreateDirectory(uploadsDir);

        DeleteUpload(b.Logo);

        // A new name per upload: with a fixed {id}{ext} name, browsers and the WhatsApp preview kept
        // showing the cached old logo at the same URL.
        var fileName = $"{b.Id}-{Guid.NewGuid():N}{ext}";
        await using (var stream = new FileStream(Path.Combine(uploadsDir, fileName), FileMode.Create))
            await clean.CopyToAsync(stream);

        b.Logo = $"/api/uploads/logos/{fileName}";
        await db.SaveChangesAsync();
        this.SetActivityDetail("Uploaded business logo");
        return Ok(new { logo = b.Logo });
    }

    // The wide photo at the top of the business's page. Without one the app draws the trade's sign there.
    [HttpPost("settings/cover")]
    [RequestSizeLimit(ImageUpload.MaxRequestBytes)]
    public async Task<IActionResult> UploadCover(IFormFile? file)
    {
        var b = await db.Businesses.FindAsync(BusinessId);
        if (b is null) return NotFound();
        if (await ImageUpload.ValidateAsync(file) is not { } ext)
            return BadRequest(new { error = ImageUpload.Error });
        var (clean, no) = await scan.TakeAsync($"business {BusinessId}", file!);
        if (no is not null) return StatusCode(no.Status, new { error = no.Error });

        var uploadsDir = Path.Combine(env.ContentRootPath, "wwwroot", "uploads", "covers");
        Directory.CreateDirectory(uploadsDir);
        var fileName = $"{b.Id}-{Guid.NewGuid():N}{ext}";
        await using (var stream = new FileStream(Path.Combine(uploadsDir, fileName), FileMode.Create))
            await clean.CopyToAsync(stream);

        var old = b.CoverPhoto;
        b.CoverPhoto = $"/api/uploads/covers/{fileName}";
        await db.SaveChangesAsync();
        DeleteUpload(old);
        this.SetActivityDetail("Uploaded page cover photo");
        return Ok(new { coverPhoto = b.CoverPhoto });
    }

    [HttpDelete("settings/cover")]
    public async Task<IActionResult> DeleteCover()
    {
        var b = await db.Businesses.FindAsync(BusinessId);
        if (b is null) return NotFound();
        var old = b.CoverPhoto;
        b.CoverPhoto = null;
        await db.SaveChangesAsync();
        DeleteUpload(old);
        this.SetActivityDetail("Removed page cover photo");
        return NoContent();
    }

    private void DeleteUpload(string? url)
    {
        if (string.IsNullOrEmpty(url)) return;
        var path = Path.Combine(env.ContentRootPath, "wwwroot", url.Replace("/api/uploads/", "uploads/").Replace('/', Path.DirectorySeparatorChar));
        if (System.IO.File.Exists(path)) System.IO.File.Delete(path);
    }

    public const int MaxChatbotMessageLength = 1000;

    // Everything here used to be accepted or silently dropped: negative booking limits, an unknown
    // language (left the old one), notify contacts that could never be reached.
    static string? SettingsInputError(UpdateSettingsRequest req, Func<string, bool> has, Business b)
    {
        // A contact is checked only when it changes: the form sends every field, also ones it
        // hides (cancel-approval number while approval is off), so a stored value saved before
        // these checks existed blocked every save with an error about a field nobody could see.
        bool Edited(string prop, string? sent, string? stored) =>
            has(prop) && !string.IsNullOrWhiteSpace(sent) && sent.Trim() != stored?.Trim();
        if (has("maxBookingsPerDay") && req.MaxBookingsPerDay is < 1 or > 1000)
            return "Max bookings per day must be between 1 and 1000, or empty for unlimited";
        if (has("maxBookingsPerWeek") && req.MaxBookingsPerWeek is < 1 or > 1000)
            return "Max bookings per week must be between 1 and 1000, or empty for unlimited";
        if (has("cancelHoursBefore") && req.CancelHoursBefore is < 1 or > 168)
            return "The time to cancel must be between 1 and 168 hours, or empty";
        // QA run 6: accepted, though the week limit then always wins.
        var day = has("maxBookingsPerDay") ? req.MaxBookingsPerDay : b.MaxBookingsPerDay;
        var week = has("maxBookingsPerWeek") ? req.MaxBookingsPerWeek : b.MaxBookingsPerWeek;
        if (day is not null && week is not null && day > week)
            return "Max bookings per day can't be more than per week";
        if (req.Language is not null && !IsLanguage(req.Language))
            return "Language must be EN, AR or HE";
        if (has("chatbotDefaultLanguage") && !string.IsNullOrWhiteSpace(req.ChatbotDefaultLanguage) && !IsLanguage(req.ChatbotDefaultLanguage))
            return "Chatbot default language must be EN, AR or HE";
        string?[] messages = [
            req.ChatbotWelcomeMessageEn, req.ChatbotWelcomeMessageAr, req.ChatbotWelcomeMessageHe,
            req.ChatbotConfirmationMessageEn, req.ChatbotConfirmationMessageAr, req.ChatbotConfirmationMessageHe,
            req.ChatbotFinalMessageEn, req.ChatbotFinalMessageAr, req.ChatbotFinalMessageHe];
        if (messages.Any(m => m is not null && m.Trim().Length > MaxChatbotMessageLength))
            return $"Chatbot messages can be at most {MaxChatbotMessageLength} characters";
        if (Edited("inquiryWhatsAppNumber", req.InquiryWhatsAppNumber, b.InquiryWhatsAppNumber) && !PhoneNormalizer.IsValid(req.InquiryWhatsAppNumber))
            return "The inquiry WhatsApp number isn't a valid phone number";
        if (Edited("cancelApprovalWhatsAppNumber", req.CancelApprovalWhatsAppNumber, b.CancelApprovalWhatsAppNumber) && !PhoneNormalizer.IsValid(req.CancelApprovalWhatsAppNumber))
            return "The cancellation-approval WhatsApp number isn't a valid phone number";
        if (Edited("inquiryEmail", req.InquiryEmail, b.InquiryEmail) && !EmailAddress.IsValid(req.InquiryEmail))
            return "The inquiry email address isn't valid";
        if (Edited("cancelApprovalEmail", req.CancelApprovalEmail, b.CancelApprovalEmail) && !EmailAddress.IsValid(req.CancelApprovalEmail))
            return "The cancellation-approval email address isn't valid";
        // The body is a JsonElement, so ValidateInputFilter's length rules never saw these (QA run 3:
        // a 300-character name, a 20,000-character description and "<b>x" as the phone all saved).
        if (req.Name is { Length: > ValidateInputFilter.MaxNameLength })
            return $"Names can be at most {ValidateInputFilter.MaxNameLength} characters.";
        if (req.Description is { Length: > MaxDescriptionLength })
            return $"Description can be at most {MaxDescriptionLength} characters";
        if (req.City is { Length: > MaxLocationLength } || req.AddressLine is { Length: > MaxLocationLength })
            return $"City and address can be at most {MaxLocationLength} characters";
        if (has("instagram") && !string.IsNullOrWhiteSpace(req.Instagram) && InstagramName(req.Instagram) is null)
            return "Write your Instagram name or paste the link to your profile";
        if (Edited("publicWhatsApp", req.PublicWhatsApp, b.PublicWhatsApp) && !PhoneNormalizer.IsValid(req.PublicWhatsApp))
            return "Please enter a valid WhatsApp number";
        // Both or neither.
        if ((has("latitude") || has("longitude")) && (req.Latitude is null != req.Longitude is null
                || (req.Latitude is { } lat && req.Longitude is { } lng && !PlaceFinder.IsPoint(lat, lng))))
            return "Invalid request";
        if (Edited("phone", req.Phone, b.Phone) && !PhoneNormalizer.IsValid(req.Phone))
            return "Please enter a valid phone number";
        return null;
    }

    // "@name", "name" or a profile link -> "name"; null when it is none of these.
    static string? InstagramName(string text)
    {
        var m = System.Text.RegularExpressions.Regex.Match(text.Trim(),
            @"\A(?:(?:https?://)?(?:www\.)?instagram\.com/|@)?([A-Za-z0-9._]{1,30})(?:/?(?:\?.*)?)\z", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        return m.Success && !m.Groups[1].Value.Equals("instagram.com", StringComparison.OrdinalIgnoreCase) ? m.Groups[1].Value : null;
    }

    private const int MaxDescriptionLength = 2000;
    private const int MaxLocationLength = 200;
    private const int MaxReasonLength = 200;

    // Enum.TryParse alone also takes "5" or "en".
    static bool IsLanguage(string value) => Enum.GetNames<Language>().Contains(value);
    // Same for photo mode: "99" parsed and was stored as an undefined value.
    static bool IsPhotoMode(string? value) => value is not null && Enum.GetNames<ItemPhotoMode>().Contains(value);

    // Sends a code to a phone or an email the owner wants alerts on, then checks it. The settings
    // form saves the contact itself afterwards.
    [HttpPost("contact-codes")]
    public async Task<IActionResult> SendContactCode([FromBody] ContactCodeRequest req, [FromServices] OwnerContactService contacts)
    {
        var isEmail = !string.IsNullOrWhiteSpace(req.Email);
        if (OwnerContactService.Clean(isEmail ? req.Email : req.Phone, isEmail) is not { } contact)
            return BadRequest(new { error = isEmail ? "Please enter a valid email address" : "Please enter a valid phone number" });
        var b = await db.Businesses.FindAsync(BusinessId);
        if (b is null) return NotFound();
        var sent = await contacts.SendAsync(b, contact, isEmail, Request.Headers["X-Lang"].ToString().ToUpperInvariant());
        if (sent.Error is not null) return StatusCode(sent.Status, new { error = sent.Error });
        return Ok(new { devCode = sent.DevCode, channel = sent.Channel });
    }

    [HttpPost("contact-codes/verify")]
    public async Task<IActionResult> VerifyContactCode([FromBody] ContactCodeRequest req, [FromServices] OwnerContactService contacts)
    {
        var isEmail = !string.IsNullOrWhiteSpace(req.Email);
        if (OwnerContactService.Clean(isEmail ? req.Email : req.Phone, isEmail) is not { } contact || string.IsNullOrWhiteSpace(req.Code)
            || !await contacts.ConfirmAsync(BusinessId, contact, req.Code))
            return BadRequest(new { error = "Invalid or expired code" });
        this.SetActivityDetail(isEmail ? "Confirmed an email for alerts" : "Confirmed a phone for alerts");
        return Ok(new { confirmed = true });
    }

    [HttpPatch("settings")]
    public async Task<IActionResult> UpdateSettings([FromBody] JsonElement body, [FromServices] OwnerContactService contacts)
    {
        var b = await db.Businesses.FindAsync(BusinessId);
        if (b is null) return NotFound();

        // A null/array body or a wrong value type ("abc" for a number) used to be a 500 that
        // echoed internal type names.
        if (body.ValueKind != JsonValueKind.Object) return BadRequest(new { error = "Invalid request" });
        UpdateSettingsRequest req;
        try
        {
            req = JsonSerializer.Deserialize<UpdateSettingsRequest>(body.GetRawText(),
                new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase })!;
        }
        catch (JsonException) { return BadRequest(new { error = "Invalid request" }); }
        // A key genuinely absent from the request body must leave that field untouched, not reset
        // it to the DTO's default -- the settings form always sends every key today, but a caller
        // sending a true partial update (e.g. just { "waitlistEnabled": true }) previously wiped
        // every other field to its default (city/address/chatbot messages to null, IsListed to
        // false, etc). Checking presence on the raw JSON, not just "is req.X null", is what
        // actually distinguishes "omitted" from "explicitly cleared" for the nullable string
        // fields below, which this form does send as explicit null when the owner clears them.
        bool Has(string prop) => body.TryGetProperty(prop, out _);

        // Cleaned like the business name: a zero-width space in a city split the directory filter
        // into two cities (QA run 10).
        static string? OneLine(string? text) => string.IsNullOrWhiteSpace(text) || TextClean.Name(text) is not { Length: > 0 } clean ? null : clean;
        var mapUrl = OneLine(req.MapUrl);
        if (mapUrl is not null
            && !mapUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            && !mapUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            return BadRequest(new { error = "Map link must start with http:// or https://" });
        if (mapUrl is { Length: > 2000 }) return BadRequest(new { error = "Map link can be at most 2000 characters" });
        if (SettingsInputError(req, Has, b) is { } settingsError) return BadRequest(new { error = settingsError });

        // Alerts go only to a phone or email whose owner typed the code sent to it.
        var phoneAfter = req.Phone ?? b.Phone;
        var inquiryPhone = await contacts.CheckPhoneAsync(b.Id, new(b.InquiryNotifyViaWhatsApp, b.InquiryWhatsAppNumber),
            new(Has("inquiryNotifyViaWhatsApp") ? req.InquiryNotifyViaWhatsApp : b.InquiryNotifyViaWhatsApp, Has("inquiryWhatsAppNumber") ? req.InquiryWhatsAppNumber : b.InquiryWhatsAppNumber),
            b.Phone, phoneAfter, b.CancelApprovalWhatsAppNumber);
        var cancelPhone = await contacts.CheckPhoneAsync(b.Id, new(b.CancelApprovalNotifyViaWhatsApp, b.CancelApprovalWhatsAppNumber),
            new(Has("cancelApprovalNotifyViaWhatsApp") ? req.CancelApprovalNotifyViaWhatsApp : b.CancelApprovalNotifyViaWhatsApp, Has("cancelApprovalWhatsAppNumber") ? req.CancelApprovalWhatsAppNumber : b.CancelApprovalWhatsAppNumber),
            b.Phone, phoneAfter, b.InquiryWhatsAppNumber);
        if ((inquiryPhone.Error ?? cancelPhone.Error) is { } phoneError) return BadRequest(new { error = phoneError });
        if ((Has("inquiryEmail") && !await contacts.MayUseEmailAsync(b, b.InquiryEmail, req.InquiryEmail, b.CancelApprovalEmail))
            || (Has("cancelApprovalEmail") && !await contacts.MayUseEmailAsync(b, b.CancelApprovalEmail, req.CancelApprovalEmail, b.InquiryEmail)))
            return BadRequest(new { error = OwnerContactService.UnconfirmedEmail });

        // Captured before assignment so we can report only the fields that actually changed --
        // the settings form always submits every field on every save, so "field is present in
        // the request" alone would make virtually every save claim to change everything.
        var oldName = b.Name;
        var oldPhone = b.Phone;
        var oldDescription = b.Description;
        var oldLanguage = b.Language;
        var oldMaxBookingsPerDay = b.MaxBookingsPerDay;
        var oldMaxBookingsPerWeek = b.MaxBookingsPerWeek;
        var oldWaitlistEnabled = b.WaitlistEnabled;
        var oldRequireApprovalOnCustomerCancel = b.RequireApprovalOnCustomerCancel;
        var oldChatbotEnabled = b.ChatbotEnabled;
        var oldChatbotWelcomeMessageEn = b.ChatbotWelcomeMessageEn;
        var oldChatbotWelcomeMessageAr = b.ChatbotWelcomeMessageAr;
        var oldChatbotWelcomeMessageHe = b.ChatbotWelcomeMessageHe;
        var oldChatbotConfirmationMessageEn = b.ChatbotConfirmationMessageEn;
        var oldChatbotConfirmationMessageAr = b.ChatbotConfirmationMessageAr;
        var oldChatbotConfirmationMessageHe = b.ChatbotConfirmationMessageHe;
        var oldChatbotFinalMessageEn = b.ChatbotFinalMessageEn;
        var oldChatbotFinalMessageAr = b.ChatbotFinalMessageAr;
        var oldChatbotFinalMessageHe = b.ChatbotFinalMessageHe;
        var oldChatbotDefaultLanguage = b.ChatbotDefaultLanguage;
        var oldChatbotInquiryEnabled = b.ChatbotInquiryEnabled;
        var oldInquiryNotifyViaWhatsApp = b.InquiryNotifyViaWhatsApp;
        var oldInquiryWhatsAppNumber = b.InquiryWhatsAppNumber;
        var oldInquiryNotifyViaEmail = b.InquiryNotifyViaEmail;
        var oldInquiryEmail = b.InquiryEmail;
        var oldCity = b.City;
        var oldAddressLine = b.AddressLine;
        var oldMapUrl = b.MapUrl;
        var (oldLatitude, oldLongitude) = (b.Latitude, b.Longitude);
        var (oldInstagram, oldPublicWhatsApp) = (b.Instagram, b.PublicWhatsApp);
        var oldIsListed = b.IsListed;
        var oldCommentsOff = b.CommentsOff;
        var oldCancelApprovalNotifyViaWhatsApp = b.CancelApprovalNotifyViaWhatsApp;
        var oldCancelApprovalWhatsAppNumber = b.CancelApprovalWhatsAppNumber;
        var oldCancelApprovalNotifyViaEmail = b.CancelApprovalNotifyViaEmail;
        var oldCancelApprovalEmail = b.CancelApprovalEmail;

        if (req.Name is not null)
        {
            // Cleaned like customer names: a zero-width or multi-line name was saved (QA run 9).
            var name = TextClean.Name(req.Name);
            if (name.Length == 0) return BadRequest(new { error = "Business name is required" });
            b.Name = name;
        }
        // Blank is "no phone": "   " was stored, and looked set (QA run 7).
        if (req.Phone is not null) b.Phone = string.IsNullOrWhiteSpace(req.Phone) ? null : req.Phone.Trim();
        if (req.Description is not null) b.Description = TextClean.Note(req.Description);
        if (req.Language is not null) b.Language = Enum.Parse<Language>(req.Language);
        // null is a real value for these two (unlimited), not "omitted" -- gated on key presence,
        // not "is req.X null", so a caller can still explicitly send null to clear a limit.
        if (Has("maxBookingsPerDay")) b.MaxBookingsPerDay = req.MaxBookingsPerDay;
        if (Has("maxBookingsPerWeek")) b.MaxBookingsPerWeek = req.MaxBookingsPerWeek;
        if (Has("cancelHoursBefore")) b.CancelHoursBefore = req.CancelHoursBefore;
        if (Has("waitlistEnabled")) b.WaitlistEnabled = req.WaitlistEnabled;
        if (Has("requireApprovalOnCustomerCancel")) b.RequireApprovalOnCustomerCancel = req.RequireApprovalOnCustomerCancel;
        if (Has("chatbotEnabled")) b.ChatbotEnabled = req.ChatbotEnabled;
        // Whitespace-only counts as "no custom message", so the built-in default is used.
        static string? Message(string? m) => string.IsNullOrWhiteSpace(m) ? null : m.Trim();
        if (Has("chatbotWelcomeMessageEn")) b.ChatbotWelcomeMessageEn = Message(req.ChatbotWelcomeMessageEn);
        if (Has("chatbotWelcomeMessageAr")) b.ChatbotWelcomeMessageAr = Message(req.ChatbotWelcomeMessageAr);
        if (Has("chatbotWelcomeMessageHe")) b.ChatbotWelcomeMessageHe = Message(req.ChatbotWelcomeMessageHe);
        if (Has("chatbotConfirmationMessageEn")) b.ChatbotConfirmationMessageEn = Message(req.ChatbotConfirmationMessageEn);
        if (Has("chatbotConfirmationMessageAr")) b.ChatbotConfirmationMessageAr = Message(req.ChatbotConfirmationMessageAr);
        if (Has("chatbotConfirmationMessageHe")) b.ChatbotConfirmationMessageHe = Message(req.ChatbotConfirmationMessageHe);
        if (Has("chatbotFinalMessageEn")) b.ChatbotFinalMessageEn = Message(req.ChatbotFinalMessageEn);
        if (Has("chatbotFinalMessageAr")) b.ChatbotFinalMessageAr = Message(req.ChatbotFinalMessageAr);
        if (Has("chatbotFinalMessageHe")) b.ChatbotFinalMessageHe = Message(req.ChatbotFinalMessageHe);
        if (Has("chatbotDefaultLanguage"))
        {
            b.ChatbotDefaultLanguage = string.IsNullOrWhiteSpace(req.ChatbotDefaultLanguage)
                ? null : Enum.Parse<Language>(req.ChatbotDefaultLanguage);
        }
        if (Has("chatbotInquiryEnabled")) b.ChatbotInquiryEnabled = req.ChatbotInquiryEnabled;
        if (Has("inquiryNotifyViaWhatsApp")) b.InquiryNotifyViaWhatsApp = req.InquiryNotifyViaWhatsApp;
        if (Has("inquiryWhatsAppNumber")) b.InquiryWhatsAppNumber = string.IsNullOrWhiteSpace(req.InquiryWhatsAppNumber) ? null : PhoneNormalizer.Normalize(req.InquiryWhatsAppNumber);
        if (Has("inquiryNotifyViaEmail")) b.InquiryNotifyViaEmail = req.InquiryNotifyViaEmail;
        if (Has("inquiryEmail")) b.InquiryEmail = string.IsNullOrWhiteSpace(req.InquiryEmail) ? null : req.InquiryEmail.Trim();
        // Discovery fields -- empty strings are still normalized to null (clearing the field),
        // only an actually-absent key leaves the current value alone.
        if (Has("city")) b.City = OneLine(req.City);
        if (Has("addressLine")) b.AddressLine = OneLine(req.AddressLine);
        if (Has("mapUrl")) b.MapUrl = mapUrl;
        if (Has("latitude") || Has("longitude")) (b.Latitude, b.Longitude) = (req.Latitude, req.Longitude);
        // A new map link that carries its point moves the business there, unless a new point came with it.
        if (b.MapUrl != oldMapUrl && (b.Latitude, b.Longitude) == (oldLatitude, oldLongitude) && PlaceFinder.FromMapUrl(b.MapUrl) is { } at)
            (b.Latitude, b.Longitude) = (at.Lat, at.Lng);
        if (Has("instagram")) b.Instagram = string.IsNullOrWhiteSpace(req.Instagram) ? null : InstagramName(req.Instagram);
        if (Has("publicWhatsApp")) b.PublicWhatsApp = string.IsNullOrWhiteSpace(req.PublicWhatsApp) ? null : PhoneNormalizer.Normalize(req.PublicWhatsApp);
        if (Has("postComments")) b.CommentsOff = !req.PostComments;
        if (Has("isListed")) b.IsListed = req.IsListed;
        if (Has("cancelApprovalNotifyViaWhatsApp")) b.CancelApprovalNotifyViaWhatsApp = req.CancelApprovalNotifyViaWhatsApp;
        if (Has("cancelApprovalWhatsAppNumber")) b.CancelApprovalWhatsAppNumber = string.IsNullOrWhiteSpace(req.CancelApprovalWhatsAppNumber) ? null : PhoneNormalizer.Normalize(req.CancelApprovalWhatsAppNumber);
        if (Has("cancelApprovalNotifyViaEmail")) b.CancelApprovalNotifyViaEmail = req.CancelApprovalNotifyViaEmail;
        if (Has("cancelApprovalEmail")) b.CancelApprovalEmail = string.IsNullOrWhiteSpace(req.CancelApprovalEmail) ? null : req.CancelApprovalEmail.Trim();
        // Only the business phone behind these alerts changed (see CheckPhoneAsync). With no old number
        // to stay on, the owner is told by email instead.
        if (inquiryPhone.Instead is { } inquiryTo)
        {
            (b.InquiryNotifyViaWhatsApp, b.InquiryWhatsAppNumber) = inquiryTo;
            if (!inquiryTo.On) b.InquiryNotifyViaEmail = true;
        }
        if (cancelPhone.Instead is { } cancelTo)
        {
            (b.CancelApprovalNotifyViaWhatsApp, b.CancelApprovalWhatsAppNumber) = cancelTo;
            if (!cancelTo.On) b.CancelApprovalNotifyViaEmail = true;
        }

        await db.SaveChangesAsync();
        // "Ask a question" switched off ends the open owner chats: they stayed open on the Chats
        // page while the bot answered inside them (QA run 11). The customer's next message starts
        // a normal booking conversation. The chat history is kept.
        if (oldChatbotInquiryEnabled && !b.ChatbotInquiryEnabled)
        {
            await db.WhatsAppConversationStates
                .Where(s => s.BusinessId == b.Id && s.ChatbotMode == ServiceListPrompt.InquiryMode)
                .ExecuteDeleteAsync();
        }

        var changes = new List<string>();
        if (b.Name != oldName) changes.Add($"name: \"{oldName}\" → \"{b.Name}\"");
        if (b.Phone != oldPhone) changes.Add($"phone: \"{oldPhone}\" → \"{b.Phone}\"");
        if (b.Description != oldDescription) changes.Add("description");
        if (b.Language != oldLanguage) changes.Add($"language: {oldLanguage} → {b.Language}");
        if (b.MaxBookingsPerDay != oldMaxBookingsPerDay)
            changes.Add($"max bookings/day: {oldMaxBookingsPerDay?.ToString() ?? "unlimited"} → {b.MaxBookingsPerDay?.ToString() ?? "unlimited"}");
        if (b.MaxBookingsPerWeek != oldMaxBookingsPerWeek)
            changes.Add($"max bookings/week: {oldMaxBookingsPerWeek?.ToString() ?? "unlimited"} → {b.MaxBookingsPerWeek?.ToString() ?? "unlimited"}");
        if (b.WaitlistEnabled != oldWaitlistEnabled) changes.Add($"waitlist {(b.WaitlistEnabled ? "enabled" : "disabled")}");
        if (b.RequireApprovalOnCustomerCancel != oldRequireApprovalOnCustomerCancel)
            changes.Add($"cancellation approval {(b.RequireApprovalOnCustomerCancel ? "required" : "not required")}");
        if (b.ChatbotEnabled != oldChatbotEnabled) changes.Add($"chatbot {(b.ChatbotEnabled ? "enabled" : "disabled")}");
        if (b.ChatbotWelcomeMessageEn != oldChatbotWelcomeMessageEn || b.ChatbotWelcomeMessageAr != oldChatbotWelcomeMessageAr || b.ChatbotWelcomeMessageHe != oldChatbotWelcomeMessageHe)
            changes.Add("chatbot welcome message");
        if (b.ChatbotConfirmationMessageEn != oldChatbotConfirmationMessageEn || b.ChatbotConfirmationMessageAr != oldChatbotConfirmationMessageAr || b.ChatbotConfirmationMessageHe != oldChatbotConfirmationMessageHe)
            changes.Add("chatbot confirmation message");
        if (b.ChatbotFinalMessageEn != oldChatbotFinalMessageEn || b.ChatbotFinalMessageAr != oldChatbotFinalMessageAr || b.ChatbotFinalMessageHe != oldChatbotFinalMessageHe)
            changes.Add("chatbot final message");
        if (b.ChatbotDefaultLanguage != oldChatbotDefaultLanguage)
            changes.Add($"chatbot default language: {(object?)oldChatbotDefaultLanguage ?? "business default"} → {(object?)b.ChatbotDefaultLanguage ?? "business default"}");
        if (b.ChatbotInquiryEnabled != oldChatbotInquiryEnabled) changes.Add($"chatbot inquiry {(b.ChatbotInquiryEnabled ? "enabled" : "disabled")}");
        if (b.InquiryNotifyViaWhatsApp != oldInquiryNotifyViaWhatsApp) changes.Add($"inquiry WhatsApp notify {(b.InquiryNotifyViaWhatsApp ? "on" : "off")}");
        if (b.InquiryWhatsAppNumber != oldInquiryWhatsAppNumber) changes.Add("inquiry WhatsApp number");
        if (b.InquiryNotifyViaEmail != oldInquiryNotifyViaEmail) changes.Add($"inquiry email notify {(b.InquiryNotifyViaEmail ? "on" : "off")}");
        if (b.InquiryEmail != oldInquiryEmail) changes.Add("inquiry email address");
        if (b.City != oldCity) changes.Add($"city: \"{oldCity}\" → \"{b.City}\"");
        if (b.AddressLine != oldAddressLine) changes.Add("address");
        if (b.MapUrl != oldMapUrl) changes.Add("map link");
        if ((b.Latitude, b.Longitude) != (oldLatitude, oldLongitude)) changes.Add("map location");
        if (b.Instagram != oldInstagram) changes.Add("Instagram");
        if (b.PublicWhatsApp != oldPublicWhatsApp) changes.Add("WhatsApp button");
        if (b.CommentsOff != oldCommentsOff) changes.Add($"post comments {(b.CommentsOff ? "off" : "on")}");
        if (b.IsListed != oldIsListed) changes.Add($"directory listing {(b.IsListed ? "on" : "off")}");
        if (b.CancelApprovalNotifyViaWhatsApp != oldCancelApprovalNotifyViaWhatsApp) changes.Add($"cancel-approval WhatsApp notify {(b.CancelApprovalNotifyViaWhatsApp ? "on" : "off")}");
        if (b.CancelApprovalWhatsAppNumber != oldCancelApprovalWhatsAppNumber) changes.Add("cancel-approval WhatsApp number");
        if (b.CancelApprovalNotifyViaEmail != oldCancelApprovalNotifyViaEmail) changes.Add($"cancel-approval email notify {(b.CancelApprovalNotifyViaEmail ? "on" : "off")}");
        if (b.CancelApprovalEmail != oldCancelApprovalEmail) changes.Add("cancel-approval email address");

        this.SetActivityDetail(changes.Count > 0 ? $"Updated settings: {string.Join(", ", changes)}" : "Updated settings (no fields changed)");

        return Ok(new { b.Id, b.Name, Language = b.Language.ToString() });
    }

    // ─── Items ──────────────────────────────────────────────────────────────

    [HttpGet("items")]
    public async Task<IActionResult> GetItems()
    {
        var items = await db.Items
            .Include(s => s.GalleryPhotos)
            .Where(s => s.BusinessId == BusinessId && s.IsActive)
            .OrderBy(s => s.NameEn)
            .ToListAsync();
        return Ok(items.Select(ToItemDto));
    }

    // Shared by create and edit -- edit used to skip the name check, and neither bounded price or
    // duration (a negative price saved; a huge one overflowed the DB column and returned 500).
    // Item names weren't even trimmed, and took zero-width text and line breaks (QA run 9).
    private static CreateItemRequest WithCleanNames(CreateItemRequest req) => req with
    {
        NameEn = TextClean.Name(req.NameEn ?? ""),
        NameAr = TextClean.Name(req.NameAr ?? ""),
        NameHe = TextClean.Name(req.NameHe ?? ""),
    };

    // Shekels and agorot: 10.555 was stored as is (QA run 11).
    private static decimal? RoundPrice(decimal? price) => price is { } p ? Math.Round(p, 2, MidpointRounding.AwayFromZero) : null;

    private static string? ItemInputError(CreateItemRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.NameEn) || string.IsNullOrWhiteSpace(req.NameAr) || string.IsNullOrWhiteSpace(req.NameHe))
            return "All name fields are required";
        // NameEn/Ar/He don't end in "Name", so the global *Name length rule skipped them.
        if (new[] { req.NameEn, req.NameAr, req.NameHe }.Any(n => n.Length > ValidateInputFilter.MaxNameLength))
            return $"Names can be at most {ValidateInputFilter.MaxNameLength} characters.";
        if (req.IsBookable && (req.DurationMinutes is null || req.DurationMinutes < 15 || req.DurationMinutes % 15 != 0))
            return "Duration must be a multiple of 15 (min 15)";
        if (req.IsBookable && req.DurationMinutes > 24 * 60)
            return "Duration can be at most 24 hours";
        if (req.Price is < 0 or > 1_000_000)
            return "Price must be between 0 and 1,000,000";
        return null;
    }

    [HttpPost("items")]
    public async Task<IActionResult> CreateItem([FromBody] CreateItemRequest req)
    {
        req = WithCleanNames(req);
        if (ItemInputError(req) is { } inputError)
            return BadRequest(new { error = inputError });
        if (!IsPhotoMode(req.PhotoMode) || !Enum.TryParse<ItemPhotoMode>(req.PhotoMode, out var photoMode))
            return BadRequest(new { error = "Invalid photo mode" });

        var item = new Item
        {
            BusinessId = BusinessId,
            NameEn = req.NameEn,
            NameAr = req.NameAr,
            NameHe = req.NameHe,
            DurationMinutes = req.IsBookable ? req.DurationMinutes : null,
            Price = RoundPrice(req.Price),
            PhotoMode = photoMode,
            IsBookable = req.IsBookable,
        };
        db.Items.Add(item);
        await db.SaveChangesAsync();
        this.SetActivityDetail($"Created item: {item.NameEn} ({DescribeBookability(item)}, {DescribePhotoMode(item.PhotoMode)})");
        return StatusCode(201, ToItemDto(item));
    }

    [HttpPatch("items/{id}")]
    public async Task<IActionResult> UpdateItem(string id, [FromBody] CreateItemRequest req)
    {
        req = WithCleanNames(req);
        if (ItemInputError(req) is { } inputError)
            return BadRequest(new { error = inputError });
        if (!IsPhotoMode(req.PhotoMode) || !Enum.TryParse<ItemPhotoMode>(req.PhotoMode, out var photoMode))
            return BadRequest(new { error = "Invalid photo mode" });

        // Deleted items are hidden, not gone: a stale tab could still edit one (QA run 4).
        var item = await db.Items.Include(s => s.GalleryPhotos)
            .FirstOrDefaultAsync(s => s.Id == id && s.BusinessId == BusinessId && s.IsActive);
        if (item is null) return NotFound(new { error = "Item not found" });

        // Captured before assignment so we can report only the fields that actually changed,
        // same approach as UpdateSettings/SaveWorkingHours above.
        var oldNameEn = item.NameEn;
        var oldNameAr = item.NameAr;
        var oldNameHe = item.NameHe;
        var oldDuration = item.DurationMinutes;
        var oldPrice = item.Price;
        var oldPhotoMode = item.PhotoMode;
        var oldIsBookable = item.IsBookable;

        item.NameEn = req.NameEn;
        item.NameAr = req.NameAr;
        item.NameHe = req.NameHe;
        item.DurationMinutes = req.IsBookable ? req.DurationMinutes : null;
        item.Price = RoundPrice(req.Price);
        item.PhotoMode = photoMode;
        item.IsBookable = req.IsBookable;

        await db.SaveChangesAsync();

        var changes = new List<string>();
        if (item.NameEn != oldNameEn) changes.Add($"name: \"{oldNameEn}\" → \"{item.NameEn}\"");
        if (item.NameAr != oldNameAr || item.NameHe != oldNameHe) changes.Add("translated names");
        if (item.IsBookable != oldIsBookable) changes.Add($"bookable: {oldIsBookable} → {item.IsBookable}");
        if (item.DurationMinutes != oldDuration) changes.Add($"duration: {DescribeDuration(oldDuration)} → {DescribeDuration(item.DurationMinutes)}");
        if (item.Price != oldPrice) changes.Add($"price: {DescribePrice(oldPrice)} → {DescribePrice(item.Price)}");
        if (item.PhotoMode != oldPhotoMode) changes.Add($"photo mode: {DescribePhotoMode(oldPhotoMode)} → {DescribePhotoMode(item.PhotoMode)}");

        this.SetActivityDetail(changes.Count > 0
            ? $"Updated item: {string.Join(", ", changes)}"
            : $"Updated item: {item.NameEn} (no changes)");

        return Ok(ToItemDto(item));
    }

    // How many upcoming appointments an item still has, for the delete confirmation: deleting one
    // said nothing about them (QA run 6). They stay booked and can still be moved or cancelled.
    [HttpGet("items/{id}/upcoming-appointments")]
    public async Task<IActionResult> GetItemUpcomingAppointments(string id)
    {
        if (!await db.Items.AnyAsync(s => s.Id == id && s.BusinessId == BusinessId)) return NotFound(new { error = "Item not found" });
        var today = DateTime.SpecifyKind(AppClock.Now.Date, DateTimeKind.Utc);
        var count = await db.Appointments.CountAsync(a => a.ItemId == id && a.BusinessId == BusinessId
            && a.Status == AppointmentStatus.CONFIRMED && a.Date >= today);
        return Ok(new { count });
    }

    [HttpDelete("items/{id}")]
    public async Task<IActionResult> DeleteItem(string id)
    {
        var item = await db.Items.FirstOrDefaultAsync(s => s.Id == id && s.BusinessId == BusinessId && s.IsActive);
        if (item is null) return NotFound(new { error = "Item not found" });
        item.IsActive = false;
        await db.SaveChangesAsync();
        this.SetActivityDetail($"Deleted item: {item.NameEn} ({DescribeBookability(item)})");
        return Ok(new { ok = true });
    }

    private static string DescribeDuration(int? minutes) => minutes is null ? "none" : $"{minutes} min";
    private static string DescribePrice(decimal? price) => price is null ? "none" : $"₪{price:F2}";
    private static string DescribeBookability(Item item) =>
        item.IsBookable ? $"{DescribeDuration(item.DurationMinutes)}, {DescribePrice(item.Price)}" : "not bookable";

    private static string DescribePhotoMode(ItemPhotoMode mode) => mode switch
    {
        ItemPhotoMode.OwnerGallery => "owner gallery photos",
        ItemPhotoMode.CustomerUpload => "customer-uploaded photo",
        ItemPhotoMode.Both => "owner gallery or customer-uploaded photo",
        _ => "no reference photo",
    };

    // ─── Item picture ───────────────────────────────────────────────────────

    [HttpGet("ready-pictures")]
    public async Task<IActionResult> GetReadyPictures() =>
        Ok(await db.ReadyPictures.OrderByDescending(p => p.CreatedAt).Select(p => new ItemGalleryPhotoDto(p.Id, p.Url)).ToListAsync());

    [HttpPost("items/{id}/photo")]
    [RequestSizeLimit(ImageUpload.MaxRequestBytes)]
    public async Task<IActionResult> UploadItemPhoto(string id, IFormFile? file)
    {
        if (await MyItem(id) is not { } item) return NotFound(new { error = "Item not found" });
        if (await ImageUpload.ValidateAsync(file) is not { } ext)
            return BadRequest(new { error = ImageUpload.Error });
        var (clean, no) = await scan.TakeAsync($"business {BusinessId}", file!);
        if (no is not null) return StatusCode(no.Status, new { error = no.Error });

        var uploadsDir = Path.Combine(env.ContentRootPath, "wwwroot", "uploads", "services");
        Directory.CreateDirectory(uploadsDir);
        var fileName = $"{item.Id}-{Guid.NewGuid():N}{ext}";
        await using (var stream = new FileStream(Path.Combine(uploadsDir, fileName), FileMode.Create))
            await clean.CopyToAsync(stream);
        return await SaveItemPhoto(item, $"{OwnItemPhotos}{fileName}");
    }

    // One of the ready pictures, or null for none.
    [HttpPut("items/{id}/photo")]
    public async Task<IActionResult> SetItemPhoto(string id, [FromBody] SetItemPhotoRequest req)
    {
        if (await MyItem(id) is not { } item) return NotFound(new { error = "Item not found" });
        var picture = string.IsNullOrEmpty(req.Picture) ? null : req.Picture;
        if (picture is not null && !System.Text.RegularExpressions.Regex.IsMatch(picture, @"\Aart:[a-z0-9-]{1,40}\z")
            && !await db.ReadyPictures.AnyAsync(p => p.Url == picture))
            return BadRequest(new { error = "This picture is no longer in the gallery" });
        return await SaveItemPhoto(item, picture);
    }

    private const string OwnItemPhotos = "/api/uploads/services/";

    private Task<Item?> MyItem(string id) => db.Items.Include(s => s.GalleryPhotos)
        .FirstOrDefaultAsync(s => s.Id == id && s.BusinessId == BusinessId && s.IsActive);

    private async Task<IActionResult> SaveItemPhoto(Item item, string? photo)
    {
        var old = item.Photo;
        item.Photo = photo;
        await db.SaveChangesAsync();
        // Ready pictures are shared with other businesses; only the item's own file goes.
        if (old != photo && old?.StartsWith(OwnItemPhotos) == true) DeleteUpload(old);
        this.SetActivityDetail($"{(photo is null ? "Removed" : "Changed")} picture of item: {item.NameEn}");
        return Ok(ToItemDto(item));
    }

    // ─── Item gallery photos ────────────────────────────────────────────────

    private const int MaxGalleryPhotos = 20;

    [HttpPost("items/{id}/gallery")]
    [RequestSizeLimit(ImageUpload.MaxRequestBytes)]
    public async Task<IActionResult> UploadGalleryPhoto(string id, IFormFile? file)
    {
        var item = await db.Items.FirstOrDefaultAsync(s => s.Id == id && s.BusinessId == BusinessId && s.IsActive);
        if (item is null) return NotFound(new { error = "Item not found" });
        // QA run 6: no cap (26 on one item).
        if (await db.ItemGalleryPhotos.CountAsync(p => p.ItemId == item.Id) >= MaxGalleryPhotos)
            return BadRequest(new { error = $"A service can have up to {MaxGalleryPhotos} photos" });

        if (await ImageUpload.ValidateAsync(file) is not { } ext)
            return BadRequest(new { error = ImageUpload.Error });
        var (clean, no) = await scan.TakeAsync($"business {BusinessId}", file!);
        if (no is not null) return StatusCode(no.Status, new { error = no.Error });

        var uploadsDir = Path.Combine(env.ContentRootPath, "wwwroot", "uploads", "gallery", item.Id);
        Directory.CreateDirectory(uploadsDir);

        var fileName = $"{Guid.NewGuid():N}{ext}";
        await using (var stream = new FileStream(Path.Combine(uploadsDir, fileName), FileMode.Create))
            await clean.CopyToAsync(stream);

        var photo = new ItemGalleryPhoto
        {
            ItemId = item.Id,
            Url = $"/api/uploads/gallery/{item.Id}/{fileName}",
        };
        db.ItemGalleryPhotos.Add(photo);
        await db.SaveChangesAsync();

        this.SetActivityDetail($"Uploaded gallery photo for item: {item.NameEn}");

        return StatusCode(201, new ItemGalleryPhotoDto(photo.Id, photo.Url));
    }

    [HttpDelete("items/{id}/gallery/{photoId}")]
    public async Task<IActionResult> DeleteGalleryPhoto(string id, string photoId)
    {
        var photo = await db.ItemGalleryPhotos.Include(p => p.Item)
            .FirstOrDefaultAsync(p => p.Id == photoId && p.ItemId == id && p.Item.BusinessId == BusinessId);
        if (photo is null) return NotFound();

        var path = Path.Combine(env.ContentRootPath, "wwwroot", photo.Url.Replace("/api/uploads/", "uploads/").Replace('/', Path.DirectorySeparatorChar));
        if (System.IO.File.Exists(path)) System.IO.File.Delete(path);

        db.ItemGalleryPhotos.Remove(photo);
        await db.SaveChangesAsync();

        this.SetActivityDetail($"Deleted gallery photo for item: {photo.Item.NameEn}");

        return Ok(new { ok = true });
    }

    // ─── Schedule ───────────────────────────────────────────────────────────

    [HttpGet("schedule")]
    public async Task<IActionResult> GetSchedule()
    {
        var wh = await db.WorkingHours.Where(w => w.BusinessId == BusinessId)
            .Select(w => new WorkingHoursDto(w.Id, w.DayOfWeek, w.StartTime, w.EndTime, w.IsActive))
            .ToListAsync();
        var brk = await db.Breaks.Where(b => b.BusinessId == BusinessId)
            .Select(b => new BreakDto(b.Id, b.DayOfWeek, b.StartTime, b.EndTime))
            .ToListAsync();
        var bsl = await db.BlockedSlots.Where(b => b.BusinessId == BusinessId)
            .OrderBy(b => b.Date)
            .Select(b => new BlockedSlotDto(b.Id, b.Date.ToString("yyyy-MM-dd"), b.StartTime, b.EndTime, b.Reason))
            .ToListAsync();
        var dates = (await db.DateHours.AsNoTracking().Where(d => d.BusinessId == BusinessId).OrderBy(d => d.Date).ToListAsync())
            .Select(d => new DateHoursDto(d.Date.ToString("yyyy-MM-dd"), d.StartTime, d.EndTime, AvailabilityService.ParseBreaks(d.Breaks))).ToList();
        return Ok(new ScheduleResponse(wh, brk, bsl, dates));
    }

    // One date on its own, from the app's calendar: closed (a full-day block), or open with its own
    // hours and breaks, also on a weekday that is usually closed. The weekly hours stay as they are.
    [HttpPut("schedule/dates/{date}")]
    public async Task<IActionResult> SetDate(string date, [FromBody] SetDateRequest req)
    {
        if (!DateTime.TryParseExact(date, "yyyy-MM-dd", null, System.Globalization.DateTimeStyles.None, out var wanted)) return BadRequest(new { error = "Invalid date" });
        if (wanted < AppClock.Now.Date) return BadRequest(new { error = "This date is in the past" });
        if (wanted > AppClock.Now.Date.AddDays(AvailabilityService.MaxDaysAhead)) return BadRequest(new { error = "This date is too far ahead" });
        var breaks = (req.Breaks ?? []).Where(b => b is not null).OrderBy(b => b.Start, StringComparer.Ordinal).ToList();
        if (req.IsOpen)
        {
            if ((TimeRangeError(req.StartTime, req.EndTime) ?? breaks.Select(b => TimeRangeError(b.Start, b.End)).FirstOrDefault(e => e is not null)) is { } error)
                return BadRequest(new { error });
            if (breaks.Count > 20 || breaks.Zip(breaks.Skip(1)).Any(p => string.CompareOrdinal(p.Second.Start, p.First.End) < 0))
                return BadRequest(new { error = "This break overlaps another break on that day" });
        }
        else if (BlockedReasonError(req.Reason) is { } reasonError) return BadRequest(new { error = reasonError });

        var day = StoredDate(date);
        try
        {
            await ReplaceDate(day, req, string.Join(',', breaks.Select(b => $"{b.Start}-{b.End}")));
        }
        catch (Exception ex) when (ex is DbUpdateException || GlobalExceptionHandler.IsWriteRace(ex))
        {
            // Saved twice at once: the other one is in now, and this one replaces it.
            db.ChangeTracker.Clear();
            await ReplaceDate(day, req, string.Join(',', breaks.Select(b => $"{b.Start}-{b.End}")));
        }
        this.SetActivityDetail(req.IsOpen ? $"Set hours for {date}: {req.StartTime}–{req.EndTime}" : $"Blocked {date} (full day)");
        return Ok(new { ok = true });
    }

    // Back to the usual hours of that weekday. Hours blocked on that date stay blocked.
    [HttpDelete("schedule/dates/{date}")]
    public async Task<IActionResult> ResetDate(string date)
    {
        if (!DateTime.TryParseExact(date, "yyyy-MM-dd", null, System.Globalization.DateTimeStyles.None, out _)) return BadRequest(new { error = "Invalid date" });
        await ReplaceDate(StoredDate(date), null, "");
        this.SetActivityDetail($"Usual hours again on {date}");
        return Ok(new { ok = true });
    }

    private async Task ReplaceDate(DateTime day, SetDateRequest? req, string breaks)
    {
        db.DateHours.RemoveRange(await db.DateHours.Where(d => d.BusinessId == BusinessId && d.Date == day).ToListAsync());
        db.BlockedSlots.RemoveRange(await db.BlockedSlots.Where(b => b.BusinessId == BusinessId && b.Date == day && b.StartTime == null).ToListAsync());
        // Removed before added: both would meet in the unique index on the date.
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SaveChangesAsync();
        if (req is { IsOpen: true }) db.DateHours.Add(new DateHours { BusinessId = BusinessId, Date = day, StartTime = req.StartTime!, EndTime = req.EndTime!, Breaks = breaks });
        else if (req is not null) db.BlockedSlots.Add(new BlockedSlot { BusinessId = BusinessId, Date = day, Reason = CleanReason(req.Reason) });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
    }

    [HttpPost("schedule")]
    public async Task<IActionResult> SaveWorkingHours([FromBody] List<WorkingHoursDto> hours)
    {
        // [null] was a 500 (QA run 10).
        if (hours.Any(h => h is null || h.DayOfWeek is < 0 or > 6)) return BadRequest(new { error = "Invalid day of week" });
        // Two rows for one day: the last silently won (QA run 11).
        if (hours.GroupBy(h => h.DayOfWeek).Any(g => g.Count() > 1)) return BadRequest(new { error = "Each day can appear only once" });
        if (hours.Where(h => h.IsActive).Select(h => TimeRangeError(h.StartTime, h.EndTime)).FirstOrDefault(e => e is not null) is { } hoursError)
            return BadRequest(new { error = hoursError });

        // Captured before assignment so we can report only the days that actually changed --
        // the schedule form always submits all 7 days on every save, mirroring UpdateSettings.
        var oldByDay = await db.WorkingHours.Where(w => w.BusinessId == BusinessId)
            .ToDictionaryAsync(w => w.DayOfWeek, w => (w.StartTime, w.EndTime, w.IsActive));

        // A closed day keeps its times for when it reopens; ones that aren't real times ("zz", "")
        // were stored as sent (QA run 4) and get the default hours instead.
        var days = hours.Select(h =>
            h.IsActive || TimeRangeError(h.StartTime, h.EndTime) is null
                ? (h.DayOfWeek, h.StartTime, h.EndTime, h.IsActive)
                : (h.DayOfWeek, "09:00", "18:00", false)).ToList();
        try
        {
            await schedulePresets.UpsertWorkingHours(BusinessId, days);
        }
        catch (Exception ex) when (ex is DbUpdateException || GlobalExceptionHandler.IsWriteRace(ex))
        {
            // A parallel first save (a double click) inserted the same new days first, or the two
            // deadlocked: the days exist now, so this save updates them. It answered 409 though it
            // had worked (QA run 11).
            db.ChangeTracker.Clear();
            await schedulePresets.UpsertWorkingHours(BusinessId, days);
        }

        var changes = new List<string>();
        foreach (var h in hours.OrderBy(h => h.DayOfWeek))
        {
            var dayName = ((DayOfWeek)h.DayOfWeek).ToString();
            if (!oldByDay.TryGetValue(h.DayOfWeek, out var old))
            {
                if (h.IsActive) changes.Add($"{dayName}: enabled ({h.StartTime}–{h.EndTime})");
                continue;
            }
            if (old.IsActive != h.IsActive)
                changes.Add(h.IsActive ? $"{dayName}: enabled ({h.StartTime}–{h.EndTime})" : $"{dayName}: disabled");
            else if (h.IsActive && (old.StartTime != h.StartTime || old.EndTime != h.EndTime))
                changes.Add($"{dayName}: {old.StartTime}–{old.EndTime} → {h.StartTime}–{h.EndTime}");
        }

        this.SetActivityDetail(changes.Count > 0 ? $"Updated working hours: {string.Join(", ", changes)}" : "Updated working hours (no changes)");

        return Ok(new { ok = true });
    }

    [HttpPost("schedule/breaks")]
    public async Task<IActionResult> AddBreak([FromBody] CreateBreakRequest req)
    {
        if (req.DayOfWeek is < 0 or > 6) return BadRequest(new { error = "Invalid day of week" });
        if (TimeRangeError(req.StartTime, req.EndTime) is { } breakError) return BadRequest(new { error = breakError });
        // The same break twice, or two that overlap, were both saved (QA run 11).
        var sameDay = await db.Breaks.Where(b => b.BusinessId == BusinessId && b.DayOfWeek == req.DayOfWeek)
            .Select(b => new { b.StartTime, b.EndTime }).ToListAsync();
        if (sameDay.Any(b => AvailabilityService.Overlaps(b.StartTime, b.EndTime, req.StartTime, req.EndTime)))
            return Conflict(new { error = "This break overlaps another break on that day" });
        var br = new Break { BusinessId = BusinessId, DayOfWeek = req.DayOfWeek, StartTime = req.StartTime, EndTime = req.EndTime };
        db.Breaks.Add(br);
        await db.SaveChangesAsync();
        this.SetActivityDetail($"Added break: {(DayOfWeek)br.DayOfWeek}s {br.StartTime}–{br.EndTime}");
        return StatusCode(201, new BreakDto(br.Id, br.DayOfWeek, br.StartTime, br.EndTime));
    }

    [HttpDelete("schedule/breaks/{id}")]
    public async Task<IActionResult> DeleteBreak(string id)
    {
        var br = await db.Breaks.FirstOrDefaultAsync(b => b.Id == id && b.BusinessId == BusinessId);
        if (br is null) return NotFound();
        db.Breaks.Remove(br);
        await db.SaveChangesAsync();
        this.SetActivityDetail($"Deleted break: {(DayOfWeek)br.DayOfWeek}s {br.StartTime}–{br.EndTime}");
        return Ok(new { ok = true });
    }

    // Shown on the Schedule page and in the booking page's "closed" note: one line, no invisible
    // characters (QA run 11).
    private static string? CleanReason(string? reason) =>
        reason is null ? null : TextClean.Name(reason) is { Length: > 0 } cleaned ? cleaned : null;

    [HttpPost("schedule/blocked")]
    public async Task<IActionResult> AddBlockedSlot([FromBody] CreateBlockedSlotRequest req)
    {
        if (BlockedTimesError(req.StartTime, req.EndTime) is { } timesError) return BadRequest(new { error = timesError });
        if (BlockedReasonError(req.Reason) is { } reasonError) return BadRequest(new { error = reasonError });
        var date = DateTime.Parse(req.Date + "T00:00:00Z").ToUniversalTime();
        // QA run 3: a past date could be blocked, and the same full day twice (duplicate rows).
        if (date.Date < AppClock.Now.Date) return BadRequest(new { error = "You can't block a date in the past" });
        if (await db.BlockedSlots.AnyAsync(b => b.BusinessId == BusinessId && b.Date == date && b.StartTime == null))
            return Conflict(new { error = "This date is already blocked" });
        // The same partial block twice made two rows (QA run 4).
        if (req.StartTime is not null && await db.BlockedSlots.AnyAsync(b => b.BusinessId == BusinessId && b.Date == date && b.StartTime == req.StartTime && b.EndTime == req.EndTime))
            return Conflict(new { error = "This time is already blocked" });
        var slot = new BlockedSlot
        {
            BusinessId = BusinessId,
            Date = date,
            StartTime = req.StartTime,
            EndTime = req.EndTime,
            Reason = CleanReason(req.Reason),
        };
        db.BlockedSlots.Add(slot);
        await db.SaveChangesAsync();

        var timeRange = slot.StartTime is not null && slot.EndTime is not null ? $" {slot.StartTime}–{slot.EndTime}" : " (full day)";
        var reasonSuffix = string.IsNullOrWhiteSpace(slot.Reason) ? "" : $" — {slot.Reason}";
        this.SetActivityDetail($"Blocked {req.Date}{timeRange}{reasonSuffix}");

        return StatusCode(201, new BlockedSlotDto(slot.Id, req.Date, slot.StartTime, slot.EndTime, slot.Reason));
    }

    // QA run 4 OWN-1: blocking a date, or switching to a schedule that closes a day, left its
    // appointments booked with no warning, and the customers still got reminders. These two
    // previews answer "which upcoming appointments would this change leave outside the opening
    // hours?" before anything is saved; the Schedule page and the preset editor show the list and
    // can cancel them (with the usual customer notice) once the change is saved.
    [HttpPost("schedule/blocked/conflicts")]
    public async Task<IActionResult> BlockedConflicts([FromBody] BlockedConflictsRequest req)
    {
        if (BlockedTimesError(req.StartTime, req.EndTime) is { } timesError) return BadRequest(new { error = timesError });
        var start = StoredDate(req.StartDate);
        var end = req.EndDate is null ? start : StoredDate(req.EndDate);
        if (end < start || (end - start).Days > 366) return BadRequest(new { error = "Invalid date range" });

        var appointments = await UpcomingConfirmedAppointments(start, end);
        return Ok(appointments
            .Where(a => req.StartTime is null || AvailabilityService.Overlaps(a.StartTime, a.EndTime, req.StartTime, req.EndTime!))
            .Select(ToConflictDto).ToList());
    }

    [HttpPost("schedule/presets/conflicts")]
    public async Task<IActionResult> PresetConflicts([FromBody] PresetConflictsRequest req)
    {
        var today = StoredDate(AppClock.Now.ToString("yyyy-MM-dd"));
        var start = req.StartDate is null ? today : StoredDate(req.StartDate);
        var permanent = req.EndDate is null;
        var end = permanent ? today.AddDays(AvailabilityService.MaxDaysAhead) : StoredDate(req.EndDate!);
        if (end < start) return BadRequest(new { error = "Invalid date range" });

        // A permanent change doesn't reach dates a scheduled range covers: they use that range's preset.
        var scheduled = permanent
            ? await db.PresetSchedules.Where(p => p.BusinessId == BusinessId && !p.Reverted).Select(p => new { p.StartDate, p.EndDate }).ToListAsync()
            : [];
        // Nor dates that have their own hours.
        var ownDates = permanent
            ? await db.DateHours.Where(d => d.BusinessId == BusinessId).Select(d => d.Date).ToListAsync()
            : [];
        var breaks = req.Breaks ?? [];
        bool Outside(Appointment a)
        {
            var dow = (int)a.Date.DayOfWeek;
            var day = req.Days.FirstOrDefault(d => d.DayOfWeek == dow);
            return day is null || !day.IsActive
                || string.CompareOrdinal(a.StartTime, day.StartTime) < 0 || string.CompareOrdinal(a.EndTime, day.EndTime) > 0
                || breaks.Any(b => b.DayOfWeek == dow && AvailabilityService.Overlaps(a.StartTime, a.EndTime, b.StartTime, b.EndTime));
        }

        var appointments = await UpcomingConfirmedAppointments(start, end);
        return Ok(appointments
            .Where(a => !scheduled.Any(r => a.Date >= r.StartDate && a.Date <= r.EndDate) && !ownDates.Contains(a.Date) && Outside(a))
            .Select(ToConflictDto).ToList());
    }

    // Dates are stored as UTC midnight of the calendar date, like BlockedSlot/Appointment.Date.
    private static DateTime StoredDate(string date) => DateTime.Parse(date + "T00:00:00Z").ToUniversalTime();

    // CONFIRMED appointments in [start, end] that haven't ended yet, nearest first.
    private async Task<List<Appointment>> UpcomingConfirmedAppointments(DateTime start, DateTime end)
    {
        var rows = await db.Appointments
            .Include(a => a.Customer).Include(a => a.Item)
            .Where(a => a.BusinessId == BusinessId && a.Status == AppointmentStatus.CONFIRMED && !a.IsWaitlistCarrier
                && a.Date >= start && a.Date <= end)
            .ToListAsync();
        return rows
            .Where(a => AppointmentStatusHelper.EffectiveStatus(a.Status, a.Date, a.EndTime) == "CONFIRMED")
            .OrderBy(a => a.Date).ThenBy(a => a.StartTime)
            .ToList();
    }

    private static ScheduleConflictDto ToConflictDto(Appointment a) => new(
        a.Id, a.Date.ToString("yyyy-MM-dd"), a.StartTime, a.EndTime,
        ActivityDetailExtensions.FullName(a.Customer.Name, a.Customer.FamilyName), a.Item.NameEn);

    // Blocks a consecutive streak of dates in one action (e.g. a week off) -- kept as a separate
    // endpoint alongside AddBlockedSlot rather than replacing it, since the owner still wants the
    // single-date picker for the common case. One transaction wraps the whole loop so a failure
    // partway rolls back the entire range instead of leaving it half-blocked; each row created is
    // otherwise an ordinary independent BlockedSlot, so the existing per-row delete endpoint needs
    // no changes to handle rows created this way.
    [HttpPost("schedule/blocked/range")]
    public async Task<IActionResult> AddBlockedRange([FromBody] CreateBlockedRangeRequest req)
    {
        var start = DateTime.Parse(req.StartDate + "T00:00:00Z").ToUniversalTime();
        var end = DateTime.Parse(req.EndDate + "T00:00:00Z").ToUniversalTime();
        if (end < start) return BadRequest(new { error = "End date cannot be before start date" });
        if (BlockedTimesError(req.StartTime, req.EndTime) is { } timesError) return BadRequest(new { error = timesError });
        if (BlockedReasonError(req.Reason) is { } reasonError) return BadRequest(new { error = reasonError });
        if (start.Date < AppClock.Now.Date) return BadRequest(new { error = "You can't block a date in the past" });
        if ((end - start).Days > 366) return BadRequest(new { error = "Range too large (max 366 days)" });

        await using var tx = await db.Database.BeginTransactionAsync();
        var created = new List<BlockedSlot>();
        // A full-day range skips dates that are already blocked for the whole day.
        var alreadyFullDay = req.StartTime is null
            ? (await db.BlockedSlots.Where(b => b.BusinessId == BusinessId && b.StartTime == null && b.Date >= start && b.Date <= end)
                .Select(b => b.Date).ToListAsync()).ToHashSet()
            : [];
        for (var d = start; d <= end; d = d.AddDays(1))
        {
            if (alreadyFullDay.Contains(d)) continue;
            var slot = new BlockedSlot { BusinessId = BusinessId, Date = d, StartTime = req.StartTime, EndTime = req.EndTime, Reason = CleanReason(req.Reason) };
            db.BlockedSlots.Add(slot);
            created.Add(slot);
        }
        await db.SaveChangesAsync();
        await tx.CommitAsync();

        var timeRange = req.StartTime is not null && req.EndTime is not null ? $" {req.StartTime}–{req.EndTime}" : " (full day)";
        var reasonSuffix = CleanReason(req.Reason) is { } cleanReason ? $" — {cleanReason}" : "";
        this.SetActivityDetail($"Blocked date range {req.StartDate}–{req.EndDate}{timeRange}{reasonSuffix}");

        return StatusCode(201, created.OrderBy(s => s.Date)
            .Select(s => new BlockedSlotDto(s.Id, s.Date.ToString("yyyy-MM-dd"), s.StartTime, s.EndTime, s.Reason))
            .ToList());
    }

    // A partial block needs both times, in order. Null/null is a full-day block. One missing time
    // used to quietly become a full-day block, and 15:00-10:00 was accepted.
    private const string TimePattern = @"^([01][0-9]|2[0-3]):[0-5][0-9]$";

    private static string? BlockedReasonError(string? reason) =>
        reason is { Length: > MaxReasonLength } ? $"Reason can be at most {MaxReasonLength} characters" : null;

    private static string? BlockedTimesError(string? startTime, string? endTime)
    {
        if (startTime is null && endTime is null) return null;
        if (string.IsNullOrWhiteSpace(startTime) || string.IsNullOrWhiteSpace(endTime))
            return "Enter both a start and an end time, or block the full day";
        return TimeRangeError(startTime, endTime);
    }

    // Working hours, breaks and preset days. Availability parses these with TimeSpan.Parse, so one
    // bad value ("ab", "25:00") used to make every availability request for the business a 500.
    private static string? TimeRangeError(string? startTime, string? endTime)
    {
        if (startTime is null || endTime is null
            || !System.Text.RegularExpressions.Regex.IsMatch(startTime, TimePattern) || !System.Text.RegularExpressions.Regex.IsMatch(endTime, TimePattern))
            return "Invalid time";
        // "HH:MM" is zero-padded, so ordinal comparison is time order.
        return string.CompareOrdinal(endTime, startTime) <= 0 ? "End time must be after start time" : null;
    }

    [HttpDelete("schedule/blocked/{id}")]
    public async Task<IActionResult> DeleteBlockedSlot(string id)
    {
        var slot = await db.BlockedSlots.FirstOrDefaultAsync(b => b.Id == id && b.BusinessId == BusinessId);
        if (slot is null) return NotFound();
        db.BlockedSlots.Remove(slot);
        await db.SaveChangesAsync();

        var timeRange = slot.StartTime is not null && slot.EndTime is not null ? $" {slot.StartTime}–{slot.EndTime}" : " (full day)";
        this.SetActivityDetail($"Unblocked {slot.Date:yyyy-MM-dd}{timeRange}");

        return Ok(new { ok = true });
    }

    // ─── Schedule presets ───────────────────────────────────────────────────
    // A named snapshot of the 7-day WorkingHours template, saveable and re-applicable later (e.g.
    // "Christmas Hours"). Applying overwrites the standing weekly template via the same
    // UpsertWorkingHours helper SaveWorkingHours uses -- it does not auto-revert; confirmed with
    // the business owner as the desired behavior.

    [HttpGet("schedule/presets")]
    public async Task<IActionResult> GetSchedulePresets()
    {
        await schedulePresets.GetOrCreateDefaultPreset(BusinessId);

        var presets = await db.SchedulePresets.Where(p => p.BusinessId == BusinessId)
            .Include(p => p.Days)
            .Include(p => p.Breaks)
            .OrderByDescending(p => p.IsDefault).ThenByDescending(p => p.CreatedAt)
            .ToListAsync();
        return Ok(presets.Select(ToPresetDto).ToList());
    }

    private static SchedulePresetDto ToPresetDto(SchedulePreset p) => new(p.Id, p.Name, p.CreatedAt, p.IsDefault,
        p.Days.OrderBy(d => d.DayOfWeek).Select(d => new SchedulePresetDayDto(d.DayOfWeek, d.StartTime, d.EndTime, d.IsActive)).ToList(),
        p.Breaks.OrderBy(b => b.DayOfWeek).ThenBy(b => b.StartTime).Select(b => new SchedulePresetBreakDto(b.DayOfWeek, b.StartTime, b.EndTime)).ToList());

    // A second preset called "Default" next to the real one was confusing (QA run 3).
    private static bool IsReservedPresetName(string name) => name.Trim().Equals("Default", StringComparison.OrdinalIgnoreCase);

    // Two presets both called "P1" can't be told apart in the picker (QA run 11).
    private Task<bool> PresetNameTaken(string name, string? exceptId)
    {
        var lower = name.Trim().ToLower();
        return db.SchedulePresets.AnyAsync(p => p.BusinessId == BusinessId && p.Id != exceptId && p.Name.ToLower() == lower);
    }

    private static void ValidateDays(List<SchedulePresetDayDto> days)
    {
        if (days.Count != 7 || days.Select(d => d.DayOfWeek).Distinct().Count() != 7 || days.Any(d => d.DayOfWeek is < 0 or > 6))
            throw new ArgumentException("Days must cover all 7 days of the week exactly once");
        // A closed day's times are never used, so only open days are checked.
        if (days.Where(d => d.IsActive).Select(d => TimeRangeError(d.StartTime, d.EndTime)).FirstOrDefault(e => e is not null) is { } error)
            throw new ArgumentException(error);
    }

    // Unlike Days there's no fixed count -- zero or many breaks per day, same as the live Break table.
    private static void ValidateBreaks(List<SchedulePresetBreakDto> breaks)
    {
        if (breaks.Any(b => b.DayOfWeek is < 0 or > 6))
            throw new ArgumentException("Break day must be between 0 and 6");
        if (breaks.Select(b => TimeRangeError(b.StartTime, b.EndTime)).FirstOrDefault(e => e is not null) is { } error)
            throw new ArgumentException(error);
    }

    [HttpPost("schedule/presets")]
    public async Task<IActionResult> SaveSchedulePreset([FromBody] SaveSchedulePresetRequest req)
    {
        req = req with { Name = TextClean.Name(req.Name ?? "") };
        if (string.IsNullOrWhiteSpace(req.Name)) return BadRequest(new { error = "Name is required" });
        if (IsReservedPresetName(req.Name)) return BadRequest(new { error = "That name is reserved for the Default schedule" });
        if (await PresetNameTaken(req.Name, null)) return Conflict(new { error = "You already have a schedule with this name" });
        var breaks = req.Breaks ?? [];
        try
        {
            ValidateDays(req.Days);
            ValidateBreaks(breaks);
        }
        catch (ArgumentException ex) { return BadRequest(new { error = ex.Message }); }

        var preset = new SchedulePreset { BusinessId = BusinessId, Name = req.Name.Trim() };
        preset.Days = req.Days.Select(d => new SchedulePresetDay
        {
            SchedulePresetId = preset.Id, DayOfWeek = d.DayOfWeek, StartTime = d.StartTime, EndTime = d.EndTime, IsActive = d.IsActive,
        }).ToList();
        preset.Breaks = breaks.Select(b => new SchedulePresetBreak
        {
            SchedulePresetId = preset.Id, DayOfWeek = b.DayOfWeek, StartTime = b.StartTime, EndTime = b.EndTime,
        }).ToList();

        db.SchedulePresets.Add(preset);
        await db.SaveChangesAsync();
        this.SetActivityDetail($"Saved schedule preset \"{preset.Name}\"");

        return StatusCode(201, ToPresetDto(preset));
    }

    [HttpPut("schedule/presets/{id}")]
    public async Task<IActionResult> UpdateSchedulePreset(string id, [FromBody] UpdateSchedulePresetRequest req)
    {
        req = req with { Name = TextClean.Name(req.Name ?? "") };
        var preset = await db.SchedulePresets.Include(p => p.Days).Include(p => p.Breaks).FirstOrDefaultAsync(p => p.Id == id && p.BusinessId == BusinessId);
        if (preset is null) return NotFound();
        var breaks = req.Breaks ?? [];
        try
        {
            ValidateDays(req.Days);
            ValidateBreaks(breaks);
        }
        catch (ArgumentException ex) { return BadRequest(new { error = ex.Message }); }

        // The Default preset's name is locked -- it's always "Default", regardless of what's sent.
        if (!preset.IsDefault)
        {
            if (string.IsNullOrWhiteSpace(req.Name)) return BadRequest(new { error = "Name is required" });
            if (IsReservedPresetName(req.Name)) return BadRequest(new { error = "That name is reserved for the Default schedule" });
            if (await PresetNameTaken(req.Name, preset.Id)) return Conflict(new { error = "You already have a schedule with this name" });
            preset.Name = req.Name.Trim();
        }
        foreach (var d in req.Days)
        {
            var existing = preset.Days.First(x => x.DayOfWeek == d.DayOfWeek);
            existing.StartTime = d.StartTime;
            existing.EndTime = d.EndTime;
            existing.IsActive = d.IsActive;
        }
        // Breaks don't have Days' fixed 7-row shape, so the count can change -- replace the whole
        // collection rather than upserting in place.
        db.SchedulePresetBreaks.RemoveRange(preset.Breaks);
        preset.Breaks = breaks.Select(b => new SchedulePresetBreak
        {
            SchedulePresetId = preset.Id, DayOfWeek = b.DayOfWeek, StartTime = b.StartTime, EndTime = b.EndTime,
        }).ToList();
        await db.SaveChangesAsync();

        // The Default preset IS the live baseline -- editing it applies immediately unless a
        // scheduled range is currently overriding the weekly template (in which case it'll take
        // effect once that range reverts back to Default).
        if (preset.IsDefault && !await schedulePresets.HasActiveSchedule(BusinessId))
            await schedulePresets.ApplyPresetToWorkingHours(preset.Id);
        // Likewise, a preset whose date range is running right now IS the live schedule -- push the
        // edit through so it doesn't sit unused until the next time the range is (re)applied.
        else if (!preset.IsDefault && await db.PresetSchedules.AnyAsync(s => s.BusinessId == BusinessId && s.PresetId == preset.Id && s.Applied && !s.Reverted))
            await schedulePresets.ApplyPresetToWorkingHours(preset.Id);

        this.SetActivityDetail($"Updated schedule preset \"{preset.Name}\"");

        return Ok(ToPresetDto(preset));
    }

    [HttpPost("schedule/presets/{id}/apply")]
    public async Task<IActionResult> ApplySchedulePreset(string id)
    {
        var preset = await db.SchedulePresets.FirstOrDefaultAsync(p => p.Id == id && p.BusinessId == BusinessId);
        if (preset is null) return NotFound();

        await schedulePresets.ApplyPresetPermanently(BusinessId, id);
        this.SetActivityDetail($"Applied schedule preset \"{preset.Name}\" (overwrote weekly working hours and the Default preset)");

        return Ok(new { ok = true });
    }

    [HttpDelete("schedule/presets/{id}")]
    public async Task<IActionResult> DeleteSchedulePreset(string id)
    {
        var preset = await db.SchedulePresets.FirstOrDefaultAsync(p => p.Id == id && p.BusinessId == BusinessId);
        if (preset is null) return NotFound();
        if (preset.IsDefault) return BadRequest(new { error = "The default schedule can't be deleted -- the system always needs a baseline." });
        try
        {
            db.SchedulePresets.Remove(preset);
            await db.SaveChangesAsync();
        }
        // A double click: the other delete got there first. It answered "used by a scheduled
        // change" (QA run 10).
        catch (DbUpdateConcurrencyException)
        {
            db.ChangeTracker.Clear();
            return NotFound();
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
            return BadRequest(new { error = "This preset is used by a pending or active scheduled change -- cancel that first." });
        }
        this.SetActivityDetail($"Deleted schedule preset \"{preset.Name}\"");
        return Ok(new { ok = true });
    }

    // ─── Preset schedules (date-range application) ─────────────────────────
    // "Apply now" (above) overwrites the weekly template immediately and permanently. This instead
    // schedules a preset to take over for a date range and automatically revert afterward -- see
    // SchedulePresetService for the actual apply/revert mechanics, which the daily
    // /api/cron/apply-scheduled-presets sweep also drives.

    [HttpGet("schedule/preset-schedule")]
    public async Task<IActionResult> GetPresetSchedule()
    {
        var schedule = await db.PresetSchedules.Include(s => s.Preset)
            .Where(s => s.BusinessId == BusinessId && !s.Reverted)
            .FirstOrDefaultAsync();
        // Wrapped in an object (never a bare null body) so the client can always deserialize the
        // response the same way, whether or not a schedule exists.
        if (schedule is null) return Ok(new PresetScheduleResponse(null));

        return Ok(new PresetScheduleResponse(new PresetScheduleDto(schedule.Id, schedule.PresetId, schedule.Preset.Name,
            schedule.StartDate.ToString("yyyy-MM-dd"), schedule.EndDate.ToString("yyyy-MM-dd"), schedule.Applied)));
    }

    [HttpPost("schedule/presets/{id}/schedule")]
    public async Task<IActionResult> SchedulePresetForRange(string id, [FromBody] SchedulePresetRangeRequest req)
    {
        var start = DateTime.Parse(req.StartDate + "T00:00:00Z").ToUniversalTime();
        var end = DateTime.Parse(req.EndDate + "T00:00:00Z").ToUniversalTime();
        if (end < start) return BadRequest(new { error = "End date cannot be before start date" });
        // A range that's already over used to count as "starting now" and replace the live hours.
        if (DateTime.Parse(req.EndDate) < AppClock.Now.Date) return BadRequest(new { error = "This date range has already ended" });

        try
        {
            var schedule = await schedulePresets.ScheduleForRange(BusinessId, id, start, end);
            var preset = await db.SchedulePresets.FirstAsync(p => p.Id == id);
            this.SetActivityDetail($"Scheduled preset \"{preset.Name}\" for {req.StartDate}–{req.EndDate}");
            return StatusCode(201, new PresetScheduleDto(schedule.Id, schedule.PresetId, preset.Name, req.StartDate, req.EndDate, schedule.Applied));
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { error = ex.Message });
        }
    }

    [HttpDelete("schedule/preset-schedule/{id}")]
    public async Task<IActionResult> CancelPresetSchedule(string id)
    {
        try
        {
            await schedulePresets.CancelPresetSchedule(BusinessId, id);
        }
        catch (InvalidOperationException)
        {
            return NotFound();
        }
        this.SetActivityDetail("Cancelled scheduled preset change");
        return Ok(new { ok = true });
    }

    // ─── Dashboard ──────────────────────────────────────────────────────────

    [HttpGet("dashboard")]
    public async Task<IActionResult> GetDashboard([FromQuery] int week = 0)
    {
        // Ten years either way is plenty; week=100000000 overflowed AddDays into a 500 (QA run 4).
        if (week is < -520 or > 520) return BadRequest(new { error = "Invalid week" });
        // a.Date is the business's local wall-clock calendar date, never converted to/from UTC
        // (see AvailabilityService) — bucket weeks by local "now" or this drifts a day near midnight.
        var now = AppClock.Now.Date;
        var weekStart = now.AddDays(week * 7 - (int)now.DayOfWeek);
        var weekEnd = weekStart.AddDays(6);

        var appointments = await db.Appointments
            .Include(a => a.Customer)
            .Include(a => a.Item)
            .Where(a => a.BusinessId == BusinessId && a.Date >= weekStart && a.Date <= weekEnd && a.Status != AppointmentStatus.CANCELLED)
            .OrderBy(a => a.Date).ThenBy(a => a.StartTime)
            .ToListAsync();

        return Ok(appointments.Select(ToDashboardDto));
    }

    // ─── Appointments ────────────────────────────────────────────────────────

    // At most this many rows per request; the page asks for the next ones with `skip` (QA run 11
    // OWN-67: "all" and "past" returned the whole history). X-Total-Count has the full count.
    public const int AppointmentsPageSize = 100;
    public const int AppointmentsMaxTake = 1000;

    [HttpGet("appointments")]
    public async Task<IActionResult> GetAppointments([FromQuery] string? filter = null, [FromQuery] string? search = null,
        [FromQuery] string? itemId = null, [FromQuery] string? status = null, [FromQuery] string? type = null,
        [FromQuery] string? startDate = null, [FromQuery] string? endDate = null, [FromQuery] int? skip = null, [FromQuery] int? take = null,
        [FromQuery] string? customerId = null)
    {
        // Same local-vs-UTC reasoning as GetDashboard above.
        var now = AppClock.Now;
        var today = now.Date;
        var nowTime = now.ToString("HH:mm");
        var query = db.Appointments
            .Include(a => a.Customer)
            .Include(a => a.Item)
            .Where(a => a.BusinessId == BusinessId && !a.IsWaitlistCarrier);

        query = filter switch
        {
            "today" => query.Where(a => a.Date == today),
            "upcoming" => query.Where(a => a.Date >= today),
            "past" => query.Where(a => a.Date < today),
            _ => query
        };

        // The page's filters run here, so a match older than the first page is still found
        // (a chat's "their appointments" searches by phone over the whole history).
        if (DateTime.TryParse(startDate, out var from)) query = query.Where(a => a.Date >= from.Date);
        if (DateTime.TryParse(endDate, out var to)) query = query.Where(a => a.Date <= to.Date);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var q = search.Trim().ToLower();
            query = query.Where(a => (a.Customer.Name.ToLower() + " " + a.Customer.FamilyName.ToLower()).Contains(q)
                || a.Customer.Phone.Contains(q));
        }
        if (!string.IsNullOrEmpty(itemId)) query = query.Where(a => a.ItemId == itemId);
        if (!string.IsNullOrEmpty(customerId)) query = query.Where(a => a.CustomerId == customerId);
        if (type == "recurring") query = query.Where(a => a.RecurringSeriesId != null);
        else if (type == "onetime") query = query.Where(a => a.RecurringSeriesId == null);
        // By the status the list shows (AppointmentStatusHelper.EffectiveStatus): a confirmed
        // appointment that has ended reads COMPLETED.
        switch (status)
        {
            case "CONFIRMED":
                query = query.Where(a => a.Status == AppointmentStatus.CONFIRMED
                    && (a.Date > today || (a.Date == today && string.Compare(a.EndTime, nowTime) > 0)));
                break;
            case "COMPLETED":
                query = query.Where(a => a.Status == AppointmentStatus.COMPLETED
                    || (a.Status == AppointmentStatus.CONFIRMED
                        && (a.Date < today || (a.Date == today && string.Compare(a.EndTime, nowTime) <= 0))));
                break;
            case "CANCELLED":
                query = query.Where(a => a.Status == AppointmentStatus.CANCELLED);
                break;
        }

        // Upcoming and today read soonest first; past and all, newest first.
        var ordered = filter is "upcoming" or "today"
            ? query.OrderBy(a => a.Date).ThenBy(a => a.StartTime).ThenBy(a => a.Id)
            : query.OrderByDescending(a => a.Date).ThenBy(a => a.StartTime).ThenBy(a => a.Id);
        var total = await query.CountAsync();
        var limit = Math.Clamp(take ?? AppointmentsPageSize, 1, AppointmentsMaxTake);
        var appointments = await ordered.Skip(Math.Max(skip ?? 0, 0)).Take(limit).ToListAsync();
        Response.Headers["X-Total-Count"] = total.ToString();

        return Ok(appointments.Select(ToDashboardDto));
    }

    // One appointment, for the phone app's appointment screen.
    [HttpGet("appointments/{id}")]
    public async Task<IActionResult> GetAppointment(string id)
    {
        var appt = await db.Appointments.Include(a => a.Customer).Include(a => a.Item)
            .FirstOrDefaultAsync(a => a.Id == id && a.BusinessId == BusinessId && !a.IsWaitlistCarrier);
        return appt is null ? NotFound(new { error = "Not found" }) : Ok(ToDashboardDto(appt));
    }

    private static DashboardAppointmentDto ToDashboardDto(Appointment a) => new(
        a.Id, a.Date.ToString("yyyy-MM-dd"), a.StartTime, a.EndTime,
        AppointmentStatusHelper.EffectiveStatus(a.Status, a.Date, a.EndTime), a.Notes,
        new CustomerSummary(a.Customer.Id, a.Customer.Name, a.Customer.FamilyName, a.Customer.Phone),
        new ItemSummary(a.Item.Id, a.Item.NameEn, a.Item.NameAr, a.Item.NameHe, a.Item.DurationMinutes, a.Item.Price),
        a.Item.Price, a.PhotoUrl, a.RecurringSeriesId, a.PendingCancellationApproval, a.AttendanceStatus,
        a.NoShow, a.Customer.OwnerNotes);

    // ─── Manual appointment creation ───────────────────────────────────────

    [HttpGet("appointments/availability")]
    public async Task<IActionResult> GetAppointmentAvailability([FromQuery] string date, [FromQuery] string itemId, [FromQuery] string? excludeAppointmentId = null,
        [FromQuery] bool recurring = false)
    {
        // A deleted item still has times for moving one of its own appointments (excludeAppointmentId):
        // deleting the item left its upcoming appointments with no times to move to (QA run 6).
        var item = await db.Items.FirstOrDefaultAsync(s => s.Id == itemId && s.BusinessId == BusinessId
            && (s.IsActive || (excludeAppointmentId != null && db.Appointments.Any(a => a.Id == excludeAppointmentId && a.ItemId == s.Id))));
        if (item is null) return NotFound(new { error = "Item not found" });
        if (!item.IsBookable || item.DurationMinutes is null) return BadRequest(new { error = "This item is not bookable" });

        // The reschedule modal passes the appointment it's moving, so it doesn't block itself.
        // The recurring form asks for the 30-minute grid only (no gap filling).
        var slots = await availability.GetAvailableSlots(BusinessId, date, item.DurationMinutes.Value, excludeAppointmentId, gapFilling: !recurring);
        return Ok(new { slots });
    }

    // Everyone who ever booked here, for the phone app's Customers screen: who was here last comes first.
    [HttpGet("customers")]
    public async Task<IActionResult> GetCustomers([FromServices] AppChatService appChat)
    {
        var now = AppClock.Now;
        var today = now.Date;
        var nowTime = now.ToString("HH:mm");
        // A confirmed appointment that has ended counts as a visit, as in the appointments list.
        var visits = await db.Appointments
            .Where(a => a.BusinessId == BusinessId && !a.IsWaitlistCarrier && a.Status != AppointmentStatus.CANCELLED)
            .Select(a => new { a.CustomerId, a.Date, a.NoShow, Over = a.Status == AppointmentStatus.COMPLETED || a.Date < today || (a.Date == today && string.Compare(a.EndTime, nowTime) <= 0) })
            .GroupBy(a => a.CustomerId)
            .Select(g => new { g.Key, Visits = g.Count(a => a.Over && !a.NoShow), NoShows = g.Count(a => a.Over && a.NoShow), Last = g.Where(a => a.Over && !a.NoShow).Max(a => (DateTime?)a.Date), Next = g.Where(a => !a.Over).Min(a => (DateTime?)a.Date) })
            .ToDictionaryAsync(g => g.Key);
        var customers = await db.Customers.Where(c => c.BusinessId == BusinessId)
            .Select(c => new { c.Id, c.Name, c.FamilyName, c.Phone, c.CustomerAccountId, c.OwnerNotes }).ToListAsync();
        var blocked = await appChat.BlockedAccountsAsync(BusinessId);
        return Ok(customers
            .Select(c => (c, v: visits.GetValueOrDefault(c.Id)))
            .OrderByDescending(x => x.v?.Last ?? x.v?.Next ?? DateTime.MinValue).ThenBy(x => x.c.Name)
            .Select(x => new CustomerListItemDto(x.c.Id, x.c.Name, x.c.FamilyName, x.c.Phone, x.v?.Visits ?? 0, x.v?.Last?.ToString("yyyy-MM-dd"), x.v?.Next?.ToString("yyyy-MM-dd"),
                x.c.CustomerAccountId, x.c.CustomerAccountId is { } account && blocked.Contains(account),
                x.v?.NoShows ?? 0, x.c.OwnerNotes)));
    }

    // The owner's own words about a customer. Never logged and never shown to the customer.
    [HttpPut("customers/{id}/notes")]
    public async Task<IActionResult> SetCustomerNotes(string id, [FromBody] OwnerNotesRequest req)
    {
        var notes = TextClean.Note(req.Notes);
        if (notes?.Length > 1000) return BadRequest(new { error = "A note can be at most 1000 characters" });
        var saved = await db.Customers.Where(c => c.Id == id && c.BusinessId == BusinessId)
            .ExecuteUpdateAsync(u => u.SetProperty(c => c.OwnerNotes, notes));
        if (saved == 0) return NotFound(new { error = "Not found" });
        this.SetActivityDetail("Changed the private notes about a customer");
        return Ok(new { notes });
    }

    // "Did not come", or the mark taken off again.
    [HttpPut("appointments/{id}/no-show")]
    public async Task<IActionResult> SetNoShow(string id, [FromBody] NoShowRequest req)
    {
        var appt = await db.Appointments.FirstOrDefaultAsync(a => a.Id == id && a.BusinessId == BusinessId && !a.IsWaitlistCarrier);
        if (appt is null) return NotFound(new { error = "Not found" });
        if (AppointmentStatusHelper.EffectiveStatus(appt.Status, appt.Date, appt.EndTime) != "COMPLETED")
            return Conflict(new { error = "Only a visit that is over can be marked" });
        appt.NoShow = req.NoShow;
        await db.SaveChangesAsync();
        this.SetActivityDetail(req.NoShow ? "Marked a customer as not coming" : "Took off a did-not-come mark");
        return Ok(new { ok = true });
    }

    // The month "yyyy-MM", or this one. This month counts up to now, so what is still to come isn't a visit yet.
    [HttpGet("summary")]
    public async Task<IActionResult> GetSummary([FromQuery] string? month = null)
    {
        var now = AppClock.Now;
        var first = new DateTime(now.Year, now.Month, 1);
        if (month is not null && (!DateTime.TryParseExact(month, "yyyy-MM", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out first)
            || first.Year is < 2000 or > 2100)) return BadRequest(new { error = "Invalid date" });
        first = DateTime.SpecifyKind(first, DateTimeKind.Utc);
        var (before, next) = (first.AddMonths(-1), first.AddMonths(1));
        var rows = await db.Appointments.Where(a => a.BusinessId == BusinessId && !a.IsWaitlistCarrier && a.Date >= before && a.Date < next)
            .Select(a => new { a.Date, a.EndTime, a.Status, a.NoShow }).ToListAsync();
        var came = rows.Where(a => !a.NoShow && AppointmentStatusHelper.EffectiveStatus(a.Status, a.Date, a.EndTime) == "COMPLETED").ToList();
        var mine = rows.Where(a => a.Date >= first).ToList();
        var visits = came.Where(a => a.Date >= first).ToList();
        var isNew = await db.Appointments.Where(a => a.BusinessId == BusinessId && !a.IsWaitlistCarrier && a.Status != AppointmentStatus.CANCELLED)
            .GroupBy(a => a.CustomerId).Select(g => g.Min(a => a.Date)).CountAsync(d => d >= first && d < next);
        return Ok(new MonthSummaryDto(first.ToString("yyyy-MM"), visits.Count, mine.Count(a => a.Status == AppointmentStatus.CANCELLED), mine.Count(a => a.NoShow), isNew,
            visits.GroupBy(a => a.Date.DayOfWeek).OrderByDescending(g => g.Count()).ThenBy(g => g.Key).Select(g => (int?)g.Key).FirstOrDefault(),
            came.Count(a => a.Date < first)));
    }

    [HttpGet("customers/search")]
    public async Task<IActionResult> SearchCustomers([FromQuery] string query)
    {
        if (string.IsNullOrWhiteSpace(query) || query.Trim().Length < 2) return Ok(Array.Empty<CustomerSummary>());
        var q = query.Trim().ToLower();
        var customers = await db.Customers
            .Where(c => c.BusinessId == BusinessId &&
                // Match against the concatenated "First Last" rather than Name/FamilyName
                // separately -- a full-name search like "John Smith" spans both columns, and
                // this alone still matches a first-name-only or last-name-only query too.
                ((c.Name.ToLower() + " " + c.FamilyName.ToLower()).Contains(q) || c.Phone.ToLower().Contains(q)))
            .OrderBy(c => c.Name).Take(20)
            .Select(c => new CustomerSummary(c.Id, c.Name, c.FamilyName, c.Phone))
            .ToListAsync();
        return Ok(customers);
    }

    [HttpPost("appointments")]
    public async Task<IActionResult> CreateAppointment([FromBody] CreateAdminAppointmentRequest req)
    {
        var business = await db.Businesses.FindAsync(BusinessId);
        if (business is null) return NotFound();

        var item = await db.Items.FirstOrDefaultAsync(s => s.Id == req.ItemId && s.BusinessId == BusinessId && s.IsActive);
        if (item is null) return NotFound(new { error = "Item not found" });
        if (!item.IsBookable || item.DurationMinutes is null) return BadRequest(new { error = "This item is not bookable" });

        string? photoUrl = null;
        if ((item.PhotoMode == ItemPhotoMode.OwnerGallery || item.PhotoMode == ItemPhotoMode.Both) && !string.IsNullOrWhiteSpace(req.GalleryPhotoId))
        {
            var photo = await db.ItemGalleryPhotos.FirstOrDefaultAsync(p => p.Id == req.GalleryPhotoId && p.ItemId == item.Id);
            if (photo is null) return BadRequest(new { error = "The selected photo is no longer available." });
            photoUrl = photo.Url;
        }
        else if ((item.PhotoMode == ItemPhotoMode.CustomerUpload || item.PhotoMode == ItemPhotoMode.Both) && !string.IsNullOrWhiteSpace(req.CustomerPhotoUrl))
        {
            if (!ImageUpload.IsCustomerPhotoUrl(req.CustomerPhotoUrl))
                return BadRequest(new { error = "Invalid photo reference." });
            photoUrl = req.CustomerPhotoUrl;
        }

        if (req.Force && AvailabilityService.ForcedSlotError(req.Date, req.StartTime, item.DurationMinutes.Value) is { } forcedError)
            return BadRequest(new { error = forcedError });
        // Without force too: AddMinutes parses the time, and "zz" was a 500 (QA run 7).
        if (AvailabilityService.SlotTimeError(req.StartTime, item.DurationMinutes.Value) is { } timeError)
            return BadRequest(new { error = timeError });

        var endTime = AvailabilityService.AddMinutes(req.StartTime, item.DurationMinutes.Value);

        // Before the slot checks: a bad phone on a taken slot answered "Slot not available" (QA run 10).
        if (await CustomerInputError(req.CustomerId, req.CustomerName, req.CustomerPhone) is { } customerInputError)
            return customerInputError;

        if (!req.Force)
        {
            var slots = await availability.GetAvailableSlots(BusinessId, req.Date, item.DurationMinutes.Value);
            if (!slots.Any(s => s.Start == req.StartTime))
                return Conflict(new { error = "Slot not available" });
        }
        else if (await availability.HasConflictingAppointment(BusinessId, req.Date, req.StartTime, endTime))
        {
            return Conflict(new { error = "This time overlaps an existing appointment" });
        }

        // After the slot checks: a refused booking (slot taken, past date, outside hours) used to
        // leave the new phone's customer row behind (QA run 9).
        var (customer, createdCustomer, customerError) = await ResolveCustomer(req.CustomerId, req.CustomerName, req.CustomerPhone, req.CustomerFamilyName);
        if (customerError is not null) return customerError;

        var requestedDate = DateTime.Parse(req.Date + "T00:00:00Z").ToUniversalTime();
        var appointment = new Appointment
        {
            BusinessId = BusinessId,
            CustomerId = customer!.Id,
            ItemId = item.Id,
            Date = requestedDate,
            StartTime = req.StartTime,
            EndTime = endTime,
            Notes = TextClean.Note(req.Notes),
            PhotoUrl = photoUrl,
            Status = AppointmentStatus.CONFIRMED,
        };
        db.Appointments.Add(appointment);

        await waitlist.ResolveForRebooking(BusinessId, requestedDate, req.StartTime, endTime);
        if (!await availability.TrySaveOrDetectConflict(BusinessId, req.Date, req.StartTime, endTime))
        {
            if (createdCustomer) await CustomerRows.RemoveIfUnusedAsync(db, customer.Id);
            return Conflict(new { error = "Slot no longer available" });
        }

        this.SetActivityDetail($"Booked appointment: {item.NameEn} for {ActivityDetailExtensions.FullName(customer.Name, customer.FamilyName)} on {req.Date} at {req.StartTime}");

        // Best-effort, same as the public booking flow -- an appointment the owner books directly
        // should still confirm on WhatsApp for a business with a linked number, not just ones the
        // customer books themselves. Sent after the response (NotificationQueue).
        await customerNotifier.QueueBookedByOwner(appointment);

        return StatusCode(201, new DashboardAppointmentDto(
            appointment.Id, req.Date, appointment.StartTime, appointment.EndTime,
            "CONFIRMED", appointment.Notes,
            new CustomerSummary(customer.Id, customer.Name, customer.FamilyName, customer.Phone),
            new ItemSummary(item.Id, item.NameEn, item.NameAr, item.NameHe, item.DurationMinutes, item.Price),
            item.Price, appointment.PhotoUrl, appointment.RecurringSeriesId));
    }

    [HttpPatch("appointments/{id}/reschedule")]
    public async Task<IActionResult> RescheduleAppointment(string id, [FromBody] RescheduleRequest req)
    {
        var appt = await db.Appointments
            .Include(a => a.Item).Include(a => a.Customer)
            .FirstOrDefaultAsync(a => a.Id == id && a.BusinessId == BusinessId);
        if (appt is null) return NotFound(new { error = "Not found" });
        if (appt.PendingCancellationApproval || AppointmentStatusHelper.EffectiveStatus(appt.Status, appt.Date, appt.EndTime) != "CONFIRMED")
            return Conflict(new { error = "This appointment can no longer be modified" });
        if (!appt.Item.IsBookable || appt.Item.DurationMinutes is null)
            return Conflict(new { error = "This appointment can no longer be modified" });

        var slots = await availability.GetAvailableSlots(BusinessId, req.Date, appt.Item.DurationMinutes.Value, appt.Id);
        if (!slots.Any(s => s.Start == req.StartTime))
            return Conflict(new { error = "Slot not available" });

        var oldDate = appt.Date.ToString("yyyy-MM-dd");
        var oldStartTime = appt.StartTime;
        // Its own current slot: nothing to move. Going on would 409 against itself (the row is
        // unchanged, so the conflict check didn't leave it out) and reset the waitlist (QA run 4).
        if (oldDate == req.Date && oldStartTime == req.StartTime)
            return Ok(new { appt.Id, Status = appt.Status.ToString() });

        // Held from here until the move commits: parallel reschedules of one appointment (or one
        // racing a cancel) all returned 200 and the last writer won, with notices for times that
        // never stuck (QA run 3).
        await using var moveTx = await db.Database.BeginTransactionAsync();
        if (!await cancellationService.TryClaimAsync(appt, appt.Status, appt.PendingCancellationApproval))
            return Conflict(new { error = "This appointment can no longer be modified" });
        var freedSlot = await waitlist.DetachForReschedule(appt);

        appt.Date = DateTime.Parse(req.Date + "T00:00:00Z").ToUniversalTime();
        appt.StartTime = req.StartTime;
        appt.EndTime = AvailabilityService.AddMinutes(req.StartTime, appt.Item.DurationMinutes.Value);
        // Both reminders are for the new time, including the 3-hours-before one.
        appt.ReminderSent = false;
        appt.ReminderSentSoon = false;
        await AttendanceQuestion.ForgetAsync(db, appt);

        await waitlist.ResolveForRebooking(BusinessId, appt.Date, appt.StartTime, appt.EndTime);
        if (!await availability.TrySaveOrDetectConflict(BusinessId, req.Date, req.StartTime, appt.EndTime))
            return Conflict(new { error = "Slot not available" });
        await moveTx.CommitAsync();
        if (freedSlot is not null)
        {
            await waitlist.NotifyForCancellation(freedSlot);
            await db.SaveChangesAsync();
        }
        if (req.NotifyCustomer)
            await customerNotifier.QueueRescheduledByOwner(appt, oldDate, oldStartTime);

        this.SetActivityDetail(
            $"Rescheduled appointment: {appt.Item.NameEn} for {ActivityDetailExtensions.FullName(appt.Customer.Name, appt.Customer.FamilyName)} from {oldDate} {oldStartTime} to {req.Date} at {req.StartTime}");

        return Ok(new { appt.Id, Status = appt.Status.ToString() });
    }

    [HttpPatch("appointments/{id}")]
    public async Task<IActionResult> UpdateAppointmentStatus(string id, [FromBody] UpdateStatusRequest req)
    {
        // The business can only cancel now — "Completed" is computed automatically once an
        // appointment's end time passes (AppointmentStatusHelper), not manually set.
        if (req.Status != nameof(AppointmentStatus.CANCELLED))
            return BadRequest(new { error = "Only cancelling is supported" });

        var appt = await db.Appointments
            .Include(a => a.Customer).Include(a => a.Item)
            .FirstOrDefaultAsync(a => a.Id == id && a.BusinessId == BusinessId);
        if (appt is null) return NotFound();

        // The owner can cancel regardless of effective status (e.g. correcting a past/completed
        // appointment after the fact) -- unlike the customer-facing cancel endpoints. Only ask
        // WaitlistService to notify if the slot hasn't started yet, since offering a slot that's
        // already under way would be a meaningless notification (it used to check the end time).
        var wasPendingApproval = appt.PendingCancellationApproval;
        var stillConfirmed = AppointmentStatusHelper.EffectiveStatus(appt.Status, appt.Date, appt.EndTime) == "CONFIRMED";
        var offeredToWaitlist = req.NotifyWaitlist && !WaitlistService.HasStarted(appt);
        if (!await cancellationService.CancelAsync(appt, notifyWaitlist: offeredToWaitlist))
        {
            // A second click (or a cancel that raced this one) finds it cancelled already: the
            // same OK the customer's own double cancel gets (QA run 7).
            var current = await db.Appointments.Where(a => a.Id == id).Select(a => a.Status).FirstAsync();
            return current == AppointmentStatus.CANCELLED
                ? Ok(new { appt.Id, Status = nameof(AppointmentStatus.CANCELLED) })
                : Conflict(new { error = "This appointment can no longer be modified" });
        }
        await db.SaveChangesAsync();
        // Not for a booking that's already over -- that's the owner correcting history.
        if (req.NotifyCustomer && stillConfirmed)
        {
            if (wasPendingApproval) await customerNotifier.QueueCancellationApproved(appt);
            else await customerNotifier.QueueCancelledByOwner(appt);
        }

        var verb = wasPendingApproval ? "Resolved cancellation request" : "Cancelled appointment";
        var suffix = offeredToWaitlist ? " (offered to waitlist)" : "";
        this.SetActivityDetail(
            $"{verb}{suffix}: {appt.Item.NameEn} for {ActivityDetailExtensions.FullName(appt.Customer.Name, appt.Customer.FamilyName)} on {appt.Date:yyyy-MM-dd} at {appt.StartTime}");

        return Ok(new { appt.Id, Status = appt.Status.ToString() });
    }

    // ─── Waitlist ───────────────────────────────────────────────────────────

    [HttpGet("appointments/{id}/waitlist")]
    public async Task<IActionResult> GetWaitlist(string id)
    {
        var appt = await db.Appointments.FirstOrDefaultAsync(a => a.Id == id && a.BusinessId == BusinessId);
        if (appt is null) return NotFound();

        var entries = await db.WaitlistEntries
            .Include(w => w.CustomerAccount)
            .Where(w => w.AppointmentId == id && w.Status != WaitlistEntryStatus.RESOLVED)
            .OrderBy(w => w.CreatedAt)
            .Select(w => new WaitlistEntrySummaryDto(
                w.Id, w.CustomerAccountId, w.CustomerAccount.Name, w.CustomerAccount.FamilyName,
                w.CustomerAccount.Phone, w.Status.ToString(), w.CreatedAt))
            .ToListAsync();

        return Ok(entries);
    }

    // ─── Keep (decline a customer's cancellation request) ────────────────────────────────────

    [HttpPost("appointments/{id}/keep")]
    public async Task<IActionResult> KeepAppointment(string id, [FromQuery] bool notifyCustomer = true)
    {
        var appt = await db.Appointments.Include(a => a.Item)
            .FirstOrDefaultAsync(a => a.Id == id && a.BusinessId == BusinessId);
        if (appt is null) return NotFound();
        if (!appt.PendingCancellationApproval)
            return Conflict(new { error = "This appointment has no cancellation request" });

        // Claimed like a cancel: "keep" racing a "replace" both succeeded, and the customer was
        // told both "still on" and "cancelled" (QA run 3).
        if (!await cancellationService.TryClaimAsync(appt, AppointmentStatus.CONFIRMED, pendingApproval: false))
            return Conflict(new { error = "This appointment can no longer be modified" });
        appt.PendingCancellationApproval = false;
        await db.SaveChangesAsync();
        // "Still on" about a visit that's already over says nothing useful (QA run 11), same rule as cancel.
        if (notifyCustomer && AppointmentStatusHelper.EffectiveStatus(appt.Status, appt.Date, appt.EndTime) == "CONFIRMED")
            await customerNotifier.QueueCancellationDeclined(appt);

        this.SetActivityDetail(
            $"Declined cancellation request: {appt.Item.NameEn} on {appt.Date:yyyy-MM-dd} at {appt.StartTime}");
        return Ok(new { appt.Id });
    }

    // ─── Replace Customer (owner-cancel Option 3: give the slot to someone else) ──────────────

    [HttpPatch("appointments/{id}/customer")]
    public async Task<IActionResult> ReplaceCustomer(string id, [FromBody] ReplaceCustomerRequest req)
    {
        var appt = await db.Appointments.Include(a => a.Item)
            .FirstOrDefaultAsync(a => a.Id == id && a.BusinessId == BusinessId);
        if (appt is null) return NotFound();
        if (AppointmentStatusHelper.EffectiveStatus(appt.Status, appt.Date, appt.EndTime) != "CONFIRMED")
            return Conflict(new { error = "This appointment can no longer be modified" });

        Customer customer;
        var createdCustomer = false;
        if (!string.IsNullOrWhiteSpace(req.WaitlistEntryId))
        {
            var entry = await db.WaitlistEntries.Include(w => w.CustomerAccount)
                .FirstOrDefaultAsync(w => w.Id == req.WaitlistEntryId && w.AppointmentId == id && w.BusinessId == BusinessId);
            if (entry is null) return NotFound(new { error = "Waitlist entry not found" });

            customer = await ResolveCustomerFromAccount(entry.CustomerAccount);
            // They now hold the slot directly -- no longer "waiting" for it. Other entries for
            // this same appointment are left as-is (still relevant if it's cancelled later).
            entry.Status = WaitlistEntryStatus.RESOLVED;
        }
        else
        {
            var (resolved, created, error) = await ResolveCustomer(req.CustomerId, req.CustomerName, req.CustomerPhone, req.CustomerFamilyName);
            if (error is not null) return error;
            customer = resolved!;
            createdCustomer = created;
            // Typed in by name/phone, someone already waiting for this slot stayed WAITING on what is
            // now their own appointment, and was offered it again once they cancelled (QA run 7).
            if (customer.CustomerAccountId is { } accountId)
                await db.WaitlistEntries
                    .Where(w => w.AppointmentId == id && w.CustomerAccountId == accountId && w.Status == WaitlistEntryStatus.WAITING)
                    .ForEachAsync(w => w.Status = WaitlistEntryStatus.RESOLVED);
        }

        // "Replacing" them with themselves cancelled the magic link they already had and sent no
        // new one (QA run 3).
        if (customer.Id == appt.CustomerId)
            return BadRequest(new { error = "This customer already has this appointment" });

        var wasPendingApproval = appt.PendingCancellationApproval;
        // The original customer keeps their own row, cancelled, and the new customer gets a fresh
        // one. Reassigning the row instead made it vanish from the original customer's list, and
        // their magic link (same row, same token) then showed the new customer's name and phone.
        // Notes, photo and recurring series belong to the original booking, so they aren't copied.
        var replacement = new Appointment
        {
            BusinessId = appt.BusinessId,
            CustomerId = customer.Id,
            ItemId = appt.ItemId,
            Date = appt.Date,
            StartTime = appt.StartTime,
            EndTime = appt.EndTime,
            Status = AppointmentStatus.CONFIRMED,
        };

        // Two saves in one transaction: the partial unique index allows one CONFIRMED row per
        // start time, so the original must be cancelled before the replacement is inserted.
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            // Claimed with one conditional UPDATE: a double-click or two staff members replacing
            // at once both passed the CONFIRMED check above, and the second insert hit the unique
            // index as a 500 (QA run 3). The row lock makes the second UPDATE wait, then match nothing.
            // The claim also compares the date and time: a customer reschedule committing first
            // used to leave the replacement on the old slot and cancel the moved booking (QA run 4).
            if (!await cancellationService.TryClaimAsync(appt, AppointmentStatus.CANCELLED, pendingApproval: false))
            {
                await tx.RollbackAsync();
                if (createdCustomer) await CustomerRows.RemoveIfUnusedAsync(db, customer.Id);
                return Conflict(new { error = "This appointment can no longer be modified" });
            }
            appt.Status = AppointmentStatus.CANCELLED;
            appt.PendingCancellationApproval = false;
            // The old customer's "coming?" badge and open question go too, like every cancel (QA run 9).
            await AttendanceQuestion.ForgetAsync(db, appt);
            await db.SaveChangesAsync();
            db.Appointments.Add(replacement);
            // Whoever is still waiting for this slot keeps waiting -- on the new appointment.
            var waiting = await db.WaitlistEntries
                .Where(w => w.AppointmentId == appt.Id && w.Status != WaitlistEntryStatus.RESOLVED)
                .ToListAsync();
            foreach (var w in waiting) w.AppointmentId = replacement.Id;
            await db.SaveChangesAsync();
            await tx.CommitAsync();
        }

        if (req.NotifyCustomer)
        {
            if (wasPendingApproval) await customerNotifier.QueueCancellationApproved(appt);
            else await customerNotifier.QueueCancelledByOwner(appt);
            await customerNotifier.QueueBookedByOwner(replacement);
        }

        var verb = wasPendingApproval ? "Resolved cancellation request by replacing customer on appointment"
            : "Replaced customer on appointment";
        this.SetActivityDetail(
            $"{verb}: {appt.Item.NameEn} on {appt.Date:yyyy-MM-dd} at {appt.StartTime} — now {ActivityDetailExtensions.FullName(customer.Name, customer.FamilyName)}");

        return Ok(new { replacement.Id, replacement.CustomerId });
    }

    // Shared by CreateAppointment and ReplaceCustomer: resolve an existing customer by id, or
    // find or create one by phone -- an existing phone with a different name is a 409, see OwnerTypedCustomer.
    // Created says the row is new and this request's: a refused booking removes it again.
    private async Task<(Customer? Customer, bool Created, IActionResult? Error)> ResolveCustomer(
        string? customerId, string? customerName, string? customerPhone, string? customerFamilyName = null)
    {
        if (await CustomerInputError(customerId, customerName, customerPhone) is { } inputError)
            return (null, false, inputError);
        if (!string.IsNullOrWhiteSpace(customerId))
            return (await db.Customers.FirstAsync(c => c.Id == customerId && c.BusinessId == BusinessId), false, null);

        // Trimmed (QA run 6), and without line breaks or invisible/direction characters (QA run 8).
        customerName = TextClean.Name(customerName!);
        customerFamilyName = customerFamilyName is null ? null : TextClean.Name(customerFamilyName);
        // Same stored format as every other path, so "050..." typed here finds the customer who
        // booked on the website or WhatsApp as "+97250..." instead of creating a duplicate.
        customerPhone = PhoneNormalizer.Normalize(customerPhone!);

        var customer = await db.Customers.FirstOrDefaultAsync(c => c.BusinessId == BusinessId && c.Phone == customerPhone);
        // Link to an existing CustomerAccount by phone, same as the public booking flow does from
        // its JWT -- otherwise an appointment the owner types in by hand for an already-registered
        // customer never shows up in that customer's own "My Bookings" until they book/reschedule
        // with this business themselves.
        var customerAccountId = (await db.CustomerAccounts.FirstOrDefaultAsync(a => a.Phone == customerPhone))?.Id;
        var created = false;
        if (customer is null)
        {
            var added = new Customer { Name = customerName, FamilyName = customerFamilyName ?? "", Phone = customerPhone, BusinessId = BusinessId, CustomerAccountId = customerAccountId };
            customer = await CustomerRows.AddOrGetExistingAsync(db, added);
            created = customer == added;
        }
        // Also when a parallel booking just added this phone: a different name passed unchecked (QA run 10).
        if (!created)
        {
            if (OwnerTypedCustomer.MatchExisting(customer, customerName, customerFamilyName) is { } conflict)
                return (null, false, Conflict(new { error = conflict }));
            if (customerAccountId is not null) customer.CustomerAccountId = customerAccountId;
        }
        return (customer, created, null);
    }

    // What's wrong with the customer as typed, checked without creating anything.
    private async Task<IActionResult?> CustomerInputError(string? customerId, string? customerName, string? customerPhone)
    {
        if (!string.IsNullOrWhiteSpace(customerId))
            return await db.Customers.AnyAsync(c => c.Id == customerId && c.BusinessId == BusinessId)
                ? null : NotFound(new { error = "Customer not found" });
        if (string.IsNullOrWhiteSpace(customerName) || string.IsNullOrWhiteSpace(customerPhone) || TextClean.Name(customerName).Length == 0)
            return BadRequest(new { error = "Customer name and phone are required" });
        return PhoneNormalizer.IsValid(customerPhone) ? null : BadRequest(new { error = "Please enter a valid phone number" });
    }

    // Replace-from-waitlist knows the customer's real account already (phone, name, family
    // name), unlike ResolveCustomer's typed-in path -- so upsert by phone the same way, but also
    // link CustomerAccountId and set FamilyName, which the typed-in path has no way to know.
    private async Task<Customer> ResolveCustomerFromAccount(CustomerAccount account)
    {
        var customer = await db.Customers.FirstOrDefaultAsync(c => c.BusinessId == BusinessId && c.Phone == account.Phone);
        if (customer is null)
        {
            customer = new Customer
            {
                Name = account.Name, FamilyName = account.FamilyName, Phone = account.Phone,
                BusinessId = BusinessId, CustomerAccountId = account.Id,
            };
            db.Customers.Add(customer);
        }
        else
        {
            customer.Name = account.Name;
            customer.FamilyName = account.FamilyName;
            customer.CustomerAccountId = account.Id;
        }
        return customer;
    }

    // ─── Reviews ────────────────────────────────────────────────────────────

    [HttpGet("reviews")]
    public async Task<IActionResult> GetReviews()
    {
        var rows = await db.Reviews
            .Where(r => r.BusinessId == BusinessId)
            .OrderByDescending(r => r.CreatedAt)
            .Select(r => new
            {
                r.Id, r.Rating, r.Comment, r.CreatedAt, r.UpdatedAt, r.IsHidden, r.OwnerReply, r.OwnerRepliedAt,
                r.CustomerAccount.Name, r.CustomerAccount.FamilyName,
                ItemName = r.Appointment.Item.NameEn,
                ItemNameAr = r.Appointment.Item.NameAr,
                ItemNameHe = r.Appointment.Item.NameHe,
            })
            .ToListAsync();

        var dtos = rows.Select(r => new AdminReviewDto(
            r.Id, r.Rating, r.Comment, $"{r.Name} {r.FamilyName}".Trim(), r.ItemName,
            r.CreatedAt, r.UpdatedAt, r.IsHidden, r.OwnerReply, r.OwnerRepliedAt, r.ItemNameAr, r.ItemNameHe));

        return Ok(dtos);
    }

    [HttpPost("reviews/{id}/reply")]
    public async Task<IActionResult> ReplyToReview(string id, [FromBody] OwnerReplyRequest req)
    {
        var reply = req.Reply?.Trim();
        if (string.IsNullOrEmpty(reply)) return BadRequest(new { error = "Reply cannot be empty" });
        if (reply.Length > 1000) return BadRequest(new { error = "Reply must be 1000 characters or fewer" });

        var review = await db.Reviews.FirstOrDefaultAsync(r => r.Id == id && r.BusinessId == BusinessId);
        if (review is null) return NotFound(new { error = "Not found" });

        review.OwnerReply = reply;
        review.OwnerRepliedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();

        this.SetActivityDetail("Replied to a customer review");
        return Ok(new { review.Id, review.OwnerReply, review.OwnerRepliedAt });
    }

    [HttpDelete("reviews/{id}/reply")]
    public async Task<IActionResult> DeleteReviewReply(string id)
    {
        var review = await db.Reviews.FirstOrDefaultAsync(r => r.Id == id && r.BusinessId == BusinessId);
        if (review is null) return NotFound(new { error = "Not found" });

        review.OwnerReply = null;
        review.OwnerRepliedAt = null;
        await db.SaveChangesAsync();

        this.SetActivityDetail("Removed a reply to a customer review");
        return Ok(new { ok = true });
    }
}

// NotifyCustomer: tell the customer on WhatsApp (the business needs a linked number).
public record UpdateStatusRequest(string Status, bool NotifyWaitlist = false, bool NotifyCustomer = true);
