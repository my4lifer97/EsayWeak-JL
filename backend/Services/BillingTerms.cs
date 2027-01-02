using System.Globalization;
using BarberSaas.Api.Models;

namespace BarberSaas.Api.Services;

// The monthly subscription owners pay for Torlink. Off (nobody can pay, no trial ends) until the
// Cardcom account AND Billing:StartsOn are both set, so entering the account's keys alone can't
// shut out the businesses that joined while it was free.
public class BillingTerms(IConfiguration config)
{
    public const int TrialDays = 30;

    // The day subscriptions open, yyyy-MM-dd.
    private DateTime? StartsOn =>
        DateTime.TryParseExact(config["Billing:StartsOn"], "yyyy-MM-dd", CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var day) ? day : null;

    public bool On(DateTime utcNow) =>
        !string.IsNullOrEmpty(config["Cardcom:TerminalNumber"]) && !string.IsNullOrEmpty(config["Cardcom:ApiName"])
        && StartsOn is { } start && start <= utcNow;

    // Everyone already here gets a whole trial from the day subscriptions open.
    public bool TrialsEnforced(DateTime utcNow) => On(utcNow) && StartsOn!.Value.AddDays(TrialDays) <= utcNow;

    public DateTime TrialEndsAt(Business business)
    {
        if (!On(DateTime.UtcNow)) return business.TrialEndsAt;
        var atLeast = StartsOn!.Value.AddDays(TrialDays);
        return business.TrialEndsAt > atLeast ? business.TrialEndsAt : atLeast;
    }

    public decimal MonthlyAmount => decimal.Parse(config["Cardcom:MonthlyAmount"] ?? "120", CultureInfo.InvariantCulture);

    // A refused card is tried again every day for this long, with the business working as usual.
    public int GraceDays => config.GetValue("Billing:GraceDays", 7);
}
