using BarberSaas.Api.Data;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Services;

// The daily run over paying businesses (GET /api/cron/charge-subscriptions).
// CardcomNextChargeAt stays on the unpaid date while a charge is being retried, so the days since
// it are the grace period. Without a token (the owner cancelled) it is the day the paid time ends.
public class SubscriptionCharges(
    AppDbContext db, ICardcomService cardcom, BillingTerms terms, NotificationOutbox outbox, IConfiguration config,
    ILogger<SubscriptionCharges> logger)
{
    public async Task<(int Total, int Charged, int Failed, int Ended)> RunAsync()
    {
        var now = DateTime.UtcNow;
        if (!terms.On(now)) return (0, 0, 0, 0);

        // A business the platform disabled can't use Torlink, so it isn't charged either.
        var due = await db.Businesses
            .Where(b => b.SubscriptionStatus == SubStatus.ACTIVE && !b.IsDisabled
                && b.CardcomNextChargeAt != null && b.CardcomNextChargeAt <= now)
            .ToListAsync();

        int charged = 0, failed = 0, ended = 0;
        foreach (var business in due)
        {
            var dueAt = business.CardcomNextChargeAt!.Value;
            if (business.CardcomToken is null)
            {
                business.CardcomNextChargeAt = null;
                // Paying the platform admin directly instead: that date rules.
                if (business.PaidUntil is null) { business.SubscriptionStatus = SubStatus.EXPIRED; ended++; }
            }
            else if (await ChargeAsync(business, dueAt))
            {
                var next = dueAt.AddMonths(1);
                // Never catch up on months it couldn't use (it was disabled).
                business.CardcomNextChargeAt = next > now ? next : now.AddMonths(1);
                charged++;
            }
            else
            {
                failed++;
                var daysLate = (int)(now - dueAt).TotalDays;
                if (daysLate >= terms.GraceDays)
                {
                    business.SubscriptionStatus = SubStatus.EXPIRED;
                    ended++;
                    Email(business, "subscriptionStopped", dueAt);
                }
                else if (daysLate is 0 or 3) Email(business, "subscriptionFailed", dueAt);
            }
            // After each one: a crash later in the run must not lose that this one has paid.
            await db.SaveChangesAsync();
        }
        return (due.Count, charged, failed, ended);
    }

    private async Task<bool> ChargeAsync(Business business, DateTime dueAt)
    {
        try
        {
            var result = await cardcom.ChargeByTokenAsync(new CardcomChargeParams(
                business.CardcomToken!, terms.MonthlyAmount, ProductName, business.Name, business.Email,
                // The same for every try at one month, so an answer that got lost can't charge twice.
                $"{business.Id}-{dueAt:yyyyMMdd}"));
            if (result.ResponseCode == 0) return true;
            logger.LogWarning("Subscription charge refused for business {BusinessId}: {Code} {Description}",
                business.Id, result.ResponseCode, result.Description);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Subscription charge failed for business {BusinessId}", business.Id);
        }
        return false;
    }

    public const string ProductName = "Torlink - מנוי חודשי";

    private void Email(Business business, string key, DateTime dueAt)
    {
        var lang = business.Language.ToString();
        outbox.AddOwnerEmail(business.Email, I18nService.T(lang, $"email.{key}Subject"),
            I18nService.T(lang, $"email.{key}Body", new()
            {
                ["businessName"] = business.Name,
                ["date"] = dueAt.AddDays(terms.GraceDays).ToString("dd/MM/yyyy"),
                ["url"] = $"{(config["AppUrl"] ?? "").TrimEnd('/')}/admin/settings",
            }), $"{key} to business {business.Id}");
    }
}
