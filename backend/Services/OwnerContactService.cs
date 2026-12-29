using System.Security.Cryptography;
using BarberSaas.Api.Data;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Services;

// The phone numbers and emails an owner's alerts go to (Inquiry* and CancelApproval* on Business):
// a new one is saved only after its owner typed the code sent to it, so nobody can point the alerts
// at someone else's phone or mailbox. The account's own email was confirmed at sign-up.
//
// Codes live in BusinessEmailOtps under a "contact:" key that no real address can equal; a consumed
// row is the proof PATCH /admin/settings looks for.
public class OwnerContactService(AppDbContext db, PhoneCodeSender phones, IEmailSender emails, RequestQuota quota, IWebHostEnvironment env, ILogger<OwnerContactService> log)
{
    public const string UnconfirmedPhone = "Confirm this phone number with the code we send to it";
    public const string UnconfirmedEmail = "Confirm this email address with the code we send to it";

    private const int CooldownSeconds = 45;
    private const int MaxPerHour = 5;
    // All of one business's contacts together, so the codes can't be used to bother strangers.
    private const int MaxPerBusinessPerHour = 10;
    private const int MaxAttempts = 5;
    private const int ExpiryMinutes = 10;
    // Long enough to finish the form and press Save.
    private static readonly TimeSpan ProofLasts = TimeSpan.FromHours(24);

    public record Sent(int Status, string? Error, string? DevCode = null, string? Channel = null);

    // The stored form of a contact, or null when it isn't a valid one.
    public static string? Clean(string? contact, bool isEmail) => isEmail
        ? EmailAddress.IsValid(contact) ? EmailAddress.Normalize(contact) : null
        : PhoneNormalizer.IsValid(contact) ? PhoneNormalizer.Normalize(contact!) : null;

    private static string Key(string businessId, string contact) => $"contact:{businessId}:{contact}";

    public async Task<Sent> SendAsync(Business business, string contact, bool isEmail, string? lang)
    {
        var key = Key(business.Id, contact);
        var since = DateTime.UtcNow.AddHours(-1);
        var recent = await db.BusinessEmailOtps.Where(o => o.Email == key && o.CreatedAt > since).Select(o => o.CreatedAt).ToListAsync();
        if (recent.Count > 0 && (DateTime.UtcNow - recent.Max()).TotalSeconds < CooldownSeconds)
            return new(429, "Please wait before requesting another code");
        if (recent.Count >= MaxPerHour || !quota.TryTake($"contact-code|{business.Id}", MaxPerBusinessPerHour, TimeSpan.FromHours(1)).Allowed)
            return new(429, "Too many requests. Try again later");

        var code = RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
        var row = new BusinessEmailOtp { Email = key, CodeHash = BCrypt.Net.BCrypt.HashPassword(code), ExpiresAt = DateTime.UtcNow.AddMinutes(ExpiryMinutes) };
        db.BusinessEmailOtps.Add(row);
        await db.SaveChangesAsync();

        if (lang is not ("EN" or "AR" or "HE")) lang = business.Language.ToString();
        string Text(string from) => I18nService.T(lang, "contact.code", new()
        {
            ["businessName"] = from,
            ["code"] = code,
            ["minutes"] = ExpiryMinutes.ToString(),
        });
        string? channel = null;
        if (isEmail)
        {
            try
            {
                await emails.SendAsync(contact, I18nService.T(lang, "contact.codeSubject", new() { ["businessName"] = Brand.Name }), Text(Brand.Name));
                channel = "email";
            }
            catch (Exception ex) { log.LogWarning(ex, "Contact code email failed for business {BusinessId}", business.Id); }
        }
        else channel = (await phones.SendAsync(contact, business, (from, _) => Text(from)))?.Channel;

        if (channel is null && !env.IsDevelopment())
        {
            // It never arrived, so asking again needs no waiting.
            db.BusinessEmailOtps.Remove(row);
            await db.SaveChangesAsync();
            return new(503, "Could not send the code right now. Try again in a few minutes");
        }
        return new(200, null, env.IsDevelopment() ? code : null, channel);
    }

    public async Task<bool> ConfirmAsync(string businessId, string contact, string code)
    {
        var key = Key(businessId, contact);
        var row = await db.BusinessEmailOtps.AsNoTracking()
            .Where(o => o.Email == key && !o.Consumed && o.ExpiresAt > DateTime.UtcNow && o.Attempts < MaxAttempts)
            .OrderByDescending(o => o.CreatedAt).FirstOrDefaultAsync();
        if (row is null) return false;
        // The try is counted before the code is checked, in one UPDATE, so many guesses at the same
        // moment can't get more than the allowed number.
        var mine = db.BusinessEmailOtps.Where(o => o.Id == row.Id && !o.Consumed && o.Attempts < MaxAttempts);
        if (await mine.ExecuteUpdateAsync(s => s.SetProperty(o => o.Attempts, o => o.Attempts + 1)) == 0) return false;
        if (!BCrypt.Net.BCrypt.Verify(Digits.ToAscii(code.Trim()), row.CodeHash)) return false;
        return await db.BusinessEmailOtps.Where(o => o.Id == row.Id && !o.Consumed)
            .ExecuteUpdateAsync(s => s.SetProperty(o => o.Consumed, true)) == 1;
    }

    private Task<bool> IsConfirmedAsync(string businessId, string contact)
    {
        var (key, since) = (Key(businessId, contact), DateTime.UtcNow - ProofLasts);
        return db.BusinessEmailOtps.AnyAsync(o => o.Email == key && o.Consumed && o.CreatedAt > since);
    }

    // Where one kind of WhatsApp alert goes: switched on or not, and the owner's own number for it
    // (blank = the business phone).
    public record PhoneAlert(bool On, string? Number);
    // Error, or how to save the alert when only the business phone behind it changed.
    public record PhoneCheck(string? Error, PhoneAlert? Instead = null);

    // An alert set before this check existed keeps working; only a new target needs a code.
    // otherNumber: the number already saved for the owner's other alert.
    public async Task<PhoneCheck> CheckPhoneAsync(string businessId, PhoneAlert before, PhoneAlert after, string? phoneBefore, string? phoneAfter, string? otherNumber)
    {
        static string? Norm(string? phone) => string.IsNullOrWhiteSpace(phone) ? null : PhoneNormalizer.Normalize(phone);
        var (saved, wanted) = (Norm(before.Number), Norm(after.Number));
        var target = wanted ?? (after.On ? Norm(phoneAfter) : null);
        var current = saved ?? (before.On ? Norm(phoneBefore) : null);
        if (target is null || target == current || target == Norm(otherNumber) || await IsConfirmedAsync(businessId, target)) return new(null);
        if (wanted is not null || saved is not null || !before.On) return new(UnconfirmedPhone);
        // The business phone is public and may change without a code, but the alerts don't follow it:
        // they stay on the old number, or are off when there was none.
        return new(null, PhoneNormalizer.IsValid(phoneBefore) ? new(true, current) : new(false, null));
    }

    public async Task<bool> MayUseEmailAsync(Business business, string? before, string? after, string? otherEmail)
    {
        if (string.IsNullOrWhiteSpace(after)) return true;
        var email = EmailAddress.Normalize(after);
        return email == EmailAddress.Normalize(before) || email == EmailAddress.Normalize(otherEmail)
            || email == EmailAddress.Normalize(business.Email) || await IsConfirmedAsync(business.Id, email);
    }
}
