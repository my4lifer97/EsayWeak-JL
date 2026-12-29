using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Services;

// Shared funnel for the places in this app that cancel an appointment, so the waitlist-notify
// hook is written once instead of duplicated at every call site. Caller still owns
// SaveChangesAsync -- keeps this composable with bulk-cancel loops (e.g. deleting a recurring
// series cancels every future occurrence in one save after the loop).
public class AppointmentCancellationService(AppDbContext db, WaitlistService waitlist, NotificationOutbox notifications, PushService push, AppChatNotices chat, IConfiguration config, OwnerEmailHealth ownerEmailHealth)
{
    // False when the appointment changed since the caller loaded it (another cancel, keep or
    // replace got there first) -- the caller should answer 409 and send nothing.
    public async Task<bool> CancelAsync(Appointment appointment, bool notifyWaitlist)
    {
        if (appointment.Status == AppointmentStatus.CANCELLED
            || !await TryClaimAsync(appointment, AppointmentStatus.CANCELLED, pendingApproval: false)) return false;
        appointment.Status = AppointmentStatus.CANCELLED;
        // The owner's "coming?" badge means nothing once it's cancelled, however that happened (QA run 8).
        appointment.AttendanceStatus = null;
        appointment.PendingCancellationApproval = false;
        if (notifyWaitlist) await waitlist.NotifyForCancellation(appointment);
        // The owner chose not to offer the slot ("cancel silently", a plain owner cancel, a
        // deleted series). Left WAITING, WaitlistQueueWorker messaged them anyway (QA run 3).
        else await waitlist.CloseQueue(appointment);
        return true;
    }

    // Compare-and-set on the row as the caller loaded it. Simultaneous cancels (magic link, My
    // Bookings, owner) all passed their status checks and each queued a "slot open" message to the
    // same waitlist entry (QA run 3). The row lock makes the later UPDATE wait, then match nothing.
    // The date and time are compared too, so a request working from a row that was moved meanwhile
    // also loses. Commits on its own unless the caller opened a transaction (a reschedule claims
    // with the same status, just to hold the row until its move commits); the caller's
    // SaveChangesAsync then writes the same values again.
    public async Task<bool> TryClaimAsync(Appointment appointment, AppointmentStatus status, bool pendingApproval)
    {
        var (loadedStatus, loadedPending) = (appointment.Status, appointment.PendingCancellationApproval);
        var (loadedDate, loadedStart) = (appointment.Date, appointment.StartTime);
        var claimed = await db.Appointments
            .Where(a => a.Id == appointment.Id && a.Status == loadedStatus && a.PendingCancellationApproval == loadedPending
                && a.Date == loadedDate && a.StartTime == loadedStart)
            .ExecuteUpdateAsync(u => u
                .SetProperty(a => a.Status, status)
                .SetProperty(a => a.PendingCancellationApproval, pendingApproval));
        return claimed == 1;
    }

    // Entry point for the 3 customer-initiated cancel paths (magic-link, logged-in "My
    // Bookings", WhatsApp "cancel" keyword). Routes through the business's own choice: finalize
    // immediately like before (RequireApprovalOnCustomerCancel off, or we simply can't reach the
    // owner), or freeze the slot and text the owner to decide instead of guessing on their
    // behalf. Status deliberately stays CONFIRMED while frozen -- the slot keeps blocking
    // availability/booking exactly as it already did, no changes needed to that logic at all.
    // False when the appointment changed since the caller loaded it (see CancelAsync).
    public async Task<bool> CancelFromCustomerAsync(Appointment appointment)
    {
        var business = await db.Businesses.FindAsync(appointment.BusinessId);
        // A disabled business's owner can't sign in to decide, so the cancel would hang as
        // "pending" for good (QA run 6).
        if (business is null || !business.RequireApprovalOnCustomerCancel || business.IsDisabled)
            return await CancelAndTellOwnerAsync(appointment, business);

        // Each channel the owner turned on. A blank contact falls back to the business's own
        // Phone/Email. WhatsApp without the business's own bot number goes from the platform's,
        // which may not be linked, so by itself it doesn't count as reaching the owner.
        var ownerWhatsApp = business.CancelApprovalWhatsAppNumber ?? business.Phone;
        // An owner who uses the app is always asked there, in the customer's chat.
        var viaApp = AppChatNotices.UsesApp(business.AppSeenAt);
        var viaWhatsApp = business.CancelApprovalNotifyViaWhatsApp && !string.IsNullOrWhiteSpace(ownerWhatsApp);
        var ownerEmail = business.CancelApprovalEmail ?? business.Email;
        // A Gmail channel known to be broken can't reach the owner either (QA run 3: the slot froze
        // while every approval email failed).
        var viaEmail = business.CancelApprovalNotifyViaEmail && !string.IsNullOrWhiteSpace(ownerEmail)
            && ownerEmailHealth.GetSnapshot().Status != "failing";

        // Can't ask anyone -- don't freeze a slot the owner will never hear about.
        if (!viaApp && !(viaWhatsApp && business.WhatsAppNumber is not null) && !viaEmail && !await push.ReachesOwnerAsync(business.Id))
            return await CancelAndTellOwnerAsync(appointment, business);

        if (!await TryClaimAsync(appointment, AppointmentStatus.CONFIRMED, pendingApproval: true)) return false;
        appointment.PendingCancellationApproval = true;
        appointment.AttendanceStatus = null;

        var customer = await db.Customers.FindAsync(appointment.CustomerId);
        var item = await db.Items.FindAsync(appointment.ItemId);
        // The language the owner picked in Settings (also their dashboard's language).
        var lang = business.Language.ToString();
        var itemName = lang switch
        {
            "AR" => item?.NameAr,
            "HE" => item?.NameHe,
            _ => item?.NameEn,
        };

        var appUrl = config["AppUrl"] ?? "";
        var message = I18nService.T(lang, "whatsapp.ownerCancellationApprovalNeeded", new()
        {
            ["customerName"] = customer?.Name ?? "",
            ["date"] = appointment.Date.ToString("yyyy-MM-dd"),
            ["time"] = appointment.StartTime,
            ["service"] = itemName ?? "",
            ["url"] = $"{appUrl}/admin/appointments",
        });

        chat.Add("asksCancel", fromOwner: false, appointment, customer?.CustomerAccountId);
        push.ToOwner(business.Id, PushService.About("push.asksCancel", appointment, business.Name, FullName(customer), item, PushService.OwnerUrl(appointment)));

        // Best-effort on each channel, sent after the response (NotificationQueue) -- the
        // appointment stays frozen (PendingCancellationApproval already set above) whether or not
        // the owner could actually be reached. Email goes through the platform's own Gmail
        // (IOwnerEmailSender), the same sender as the owner credentials email from the
        // platform-admin panel, not the Brevo system-mail chain.
        if (viaWhatsApp)
            notifications.AddOwnerWhatsApp(business, ownerWhatsApp!, message,
                $"cancellation-approval WhatsApp to the owner of business {business.Id} for appointment {appointment.Id}");
        if (viaEmail)
            notifications.AddOwnerEmail(ownerEmail!,
                I18nService.T(lang, "email.ownerCancellationApprovalSubject", new() { ["businessName"] = business.Name }), message,
                $"cancellation-approval email to the owner of business {business.Id} for appointment {appointment.Id}");
        return true;
    }

    private async Task<bool> CancelAndTellOwnerAsync(Appointment appointment, Business? business)
    {
        if (!await CancelAsync(appointment, notifyWaitlist: true)) return false;
        if (business is null) return true;
        var customer = await db.Customers.FindAsync(appointment.CustomerId);
        chat.Add("customerCancelled", fromOwner: false, appointment, customer?.CustomerAccountId);
        if (push.Enabled)
            push.ToOwner(business.Id, PushService.About("push.customerCancelled", appointment, business.Name,
                FullName(customer), await db.Items.FindAsync(appointment.ItemId), PushService.OwnerUrl(appointment)));
        return true;
    }

    private static string FullName(Customer? customer) =>
        customer is null ? "" : ActivityDetailExtensions.FullName(customer.Name, customer.FamilyName);
}
