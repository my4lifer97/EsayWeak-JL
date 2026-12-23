using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Services;

// Text is asked for once per phone, in that phone's language. Url: the app screen a tap opens.
public record PushNote(Func<string, string> Title, Func<string, string> Text, string Url);

// The mobile app's phone notifications. Only decides what to tell whom; the sending runs after the
// request (NotificationOutbox -> PushDelivery). Does nothing until Firebase:ServiceAccount is set.
public class PushService(AppDbContext db, NotificationOutbox outbox, IPushSender sender)
{
    public bool Enabled => sender.Enabled;

    public void ToCustomer(string? accountId, PushNote note)
    {
        if (!Enabled || accountId is null) return;
        outbox.Add($"push to customer account {accountId}", sp => sp.GetRequiredService<PushDelivery>().SendAsync(null, accountId, note));
    }

    public void ToOwner(string businessId, PushNote note)
    {
        if (!Enabled) return;
        outbox.Add($"push to the owner of business {businessId}", sp => sp.GetRequiredService<PushDelivery>().SendAsync(businessId, null, note));
    }

    public async Task<bool> ReachesOwnerAsync(string businessId) =>
        Enabled && await db.PushDevices.AnyAsync(d => d.BusinessId == businessId);

    // A notice about an appointment; key is a "push.*" text. extra adds or replaces placeholders.
    public static PushNote About(string key, Appointment appointment, string businessName, string customerName, Item? item, string url,
        Dictionary<string, string>? extra = null)
    {
        var date = appointment.Date.ToString("d.M");
        var time = appointment.StartTime;
        return new(lang => I18nService.T(lang, $"{key}.title"), lang =>
        {
            var service = lang switch { "AR" => item?.NameAr, "HE" => item?.NameHe, _ => item?.NameEn };
            var args = new Dictionary<string, string>
            {
                ["businessName"] = businessName,
                ["customerName"] = customerName,
                ["service"] = string.IsNullOrWhiteSpace(service) ? item?.NameEn ?? "" : service,
                ["date"] = date,
                ["time"] = time,
            };
            foreach (var (k, v) in extra ?? []) args[k] = v;
            return I18nService.T(lang, key, args);
        }, url);
    }

    // Needs Business, Customer and Item loaded; oldDate is "yyyy-MM-dd".
    public static PushNote MovedByCustomer(Appointment appointment, string oldDate, string oldStartTime) =>
        About("push.customerMoved", appointment, appointment.Business.Name,
            ActivityDetailExtensions.FullName(appointment.Customer.Name, appointment.Customer.FamilyName), appointment.Item, OwnerUrl(appointment),
            new() { ["oldDate"] = ShortDate(oldDate), ["oldTime"] = oldStartTime });

    public static string ShortDate(string date) => DateTime.Parse(date).ToString("d.M");

    public static string CustomerUrl(Appointment appointment) => $"/account/bookings/{appointment.Id}";
    public static string OwnerUrl(Appointment appointment) => $"/admin/appointments/{appointment.Id}";
}

// Sends one note to every phone of a customer account or a business.
public class PushDelivery(AppDbContext db, IPushSender sender)
{
    public async Task SendAsync(string? businessId, string? accountId, PushNote note)
    {
        var devices = await db.PushDevices.AsNoTracking()
            .Where(d => businessId != null ? d.BusinessId == businessId : d.CustomerAccountId == accountId).ToListAsync();
        // A phone that registered twice at the same moment still gets one.
        devices = devices.DistinctBy(d => d.Token).ToList();
        Exception? failed = null;
        foreach (var device in devices)
        {
            try
            {
                if (!await sender.SendAsync(device.Token, note.Title(device.Language), note.Text(device.Language), note.Url))
                    await db.PushDevices.Where(d => d.Token == device.Token).ExecuteDeleteAsync();
            }
            // One phone's failure doesn't keep the message from the others.
            catch (Exception ex) { failed = ex; }
        }
        if (failed is not null) throw new InvalidOperationException("A push notification could not be sent", failed);
    }
}
