using System.Text.Json;
using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Services;

// What an automatic chat message was about, as it was when it was written. Dates are "yyyy-MM-dd".
public record AppChatDetails(string ItemId, string Date, string Time, string? OldDate = null, string? OldTime = null, List<string>? Dates = null);

// How an automatic message reads to one side, and what that side can still do about it. Url: the
// app screen for "take" and "again".
public record AppChatNoticeDto(string Kind, string Title, string? AppointmentId, List<string> Actions, string? Url, bool Over);

// Automatic messages in the app: everything WhatsApp used to tell customers and owners about a
// booking. They are shown on Notifications; only the ones about talking (Talks) are in the chat.
// One row is read by both sides, each in its own words and language
// (Texts), so the row keeps only the kind and the facts. Written after the request succeeded
// (NotificationOutbox), whether or not a WhatsApp number is linked.
public class AppChatNotices(NotificationOutbox outbox)
{
    // Who opened the app this recently is told there and not on WhatsApp. Anyone else still gets
    // the WhatsApp message (when a number is linked), or nobody would tell them.
    public static readonly TimeSpan AppUserFor = TimeSpan.FromDays(30);
    public static DateTime AppUserSince => DateTime.UtcNow - AppUserFor;
    public static bool UsesApp(DateTime? seenAt) => seenAt > AppUserSince;

    // Kind -> the texts (I18nService) each side reads: title and body.
    private record Side(string Title, string Text);
    private static Side Push(string key) => new($"push.{key}.title", $"push.{key}");
    private static Side Line(string title, string text = "chat.line") => new(title, text);
    private static readonly Dictionary<string, (Side Customer, Side Owner)> Texts = new()
    {
        // The customer did it.
        ["booked"] = (Push("ownerBooked"), Push("booked")),
        ["customerMoved"] = (Line("push.ownerMoved.title", "chat.moved"), Push("customerMoved")),
        ["customerCancelled"] = (Line("push.ownerCancelled.title", "push.cancelApproved"), Push("customerCancelled")),
        ["asksCancel"] = (Line("chat.asksCancel.title", "chat.asksCancel"), Line("push.asksCancel.title")),
        ["coming"] = (Line("chat.coming.title", "push.ownerBooked"), Line("chat.comingOwner.title")),
        // The owner or the system did it.
        ["ownerBooked"] = (Push("ownerBooked"), Line("chat.youBooked.title")),
        ["ownerBookedSeries"] = (Push("ownerBookedSeries"), Line("push.ownerBookedSeries.title", "chat.lineSeries")),
        ["ownerCancelled"] = (Push("ownerCancelled"), Line("chat.youCancelled.title")),
        ["ownerCancelledSeries"] = (Push("ownerCancelledSeries"), Line("push.ownerCancelledSeries.title", "chat.lineSeries")),
        ["ownerMoved"] = (Push("ownerMoved"), Line("chat.youMoved.title", "chat.lineMoved")),
        ["cancelApproved"] = (Push("cancelApproved"), Line("chat.youApproved.title")),
        ["cancelDeclined"] = (Push("cancelDeclined"), Line("chat.youDeclined.title")),
        ["reminderTomorrow"] = (Push("reminderTomorrow"), Line("chat.reminded.title")),
        ["reminderSoon"] = (Push("reminderSoon"), Line("chat.reminded.title")),
        ["slotOpen"] = (Push("slotOpen"), Line("chat.offered.title")),
    };
    // About talking, not about a booking (AppChatService): no appointment and no Details.
    public static readonly string[] Talks = ["talkAsked", "talkWithdrawn", "talkOpened", "talkDeclined", "talkEnded", "talkEndedServices"];
    public static string TalkKey(string kind) => kind == "talkEndedServices" ? "chat.talkEnded" : $"chat.{kind}";
    private static readonly HashSet<string> Ended = ["customerCancelled", "ownerCancelled", "ownerCancelledSeries", "cancelApproved"];

    public static AppChatDetails About(Appointment a, string? oldDate = null, string? oldTime = null, List<string>? dates = null) =>
        new(a.ItemId, a.Date.ToString("yyyy-MM-dd"), a.StartTime, oldDate, oldTime, dates);

    // From the customer to the owner, or (fromOwner) the other way. Nothing for a customer without
    // an account: they have no chat.
    public void Add(string kind, bool fromOwner, Appointment appointment, string? accountId, AppChatDetails? details = null)
    {
        if (accountId is null) return;
        var row = Row(kind, fromOwner, appointment, accountId, details);
        outbox.Add($"chat notice {kind} for appointment {appointment.Id}", sp => SaveAsync(sp.GetRequiredService<AppDbContext>(), row));
    }

    public static AppChatMessage Row(string kind, bool fromOwner, Appointment appointment, string accountId, AppChatDetails? details = null) => new()
    {
        BusinessId = appointment.BusinessId, CustomerAccountId = accountId, FromOwner = fromOwner, Kind = kind,
        AppointmentId = appointment.Id, Details = JsonSerializer.Serialize(details ?? About(appointment)),
        // "Coming" is good news that needs nothing from the owner: no unread number for it.
        IsRead = kind == "coming",
    };

    public static Task SaveAsync(AppDbContext db, AppChatMessage row)
    {
        db.AppChatMessages.Add(row);
        return db.SaveChangesAsync();
    }

    public static string Language(HttpRequest request) =>
        request.Headers["X-Lang"].ToString().ToUpperInvariant() is var lang && (lang is "AR" or "HE" or "EN") ? lang : "HE";

    public record Source(string Id, string BusinessId, string AccountId, string? Kind, string? AppointmentId, string? Details);

    // The text (and buttons) of the automatic ones among these messages, by message id. All
    // belong to one customer or to one business.
    public static async Task<Dictionary<string, (string Text, AppChatNoticeDto Notice)>> RenderAsync(AppDbContext db, IReadOnlyCollection<Source> messages, bool forOwner, string lang)
    {
        var result = await RenderTalksAsync(db, messages.Where(m => m.Kind is not null && Talks.Contains(m.Kind)).ToList(), forOwner, lang);
        var notices = messages.Where(m => m.Kind is not null && Texts.ContainsKey(m.Kind)).ToList();
        if (notices.Count == 0) return result;

        var details = notices.ToDictionary(m => m.Id, m => JsonSerializer.Deserialize<AppChatDetails>(m.Details!)!);
        var businessIds = notices.Select(m => m.BusinessId).Distinct().ToList();
        var accountIds = notices.Select(m => m.AccountId).Distinct().ToList();
        var appointmentIds = notices.Select(m => m.AppointmentId!).Distinct().ToList();
        var itemIds = details.Values.Select(d => d.ItemId).Distinct().ToList();

        var businesses = await db.Businesses.AsNoTracking().Where(b => businessIds.Contains(b.Id)).ToDictionaryAsync(b => b.Id);
        var items = await db.Items.AsNoTracking().Where(i => itemIds.Contains(i.Id)).ToDictionaryAsync(i => i.Id);
        var appointments = await db.Appointments.AsNoTracking().Include(a => a.Customer).Where(a => appointmentIds.Contains(a.Id)).ToDictionaryAsync(a => a.Id);
        var names = (await db.CustomerAccounts.Where(a => accountIds.Contains(a.Id)).Select(a => new { a.Id, a.Name, a.FamilyName }).ToListAsync())
            .ToDictionary(a => a.Id, a => ActivityDetailExtensions.FullName(a.Name, a.FamilyName));
        // Buttons only on the newest message about a booking: ten old ones would all offer "cancel".
        var newest = (await db.AppChatMessages
                .Where(m => m.AppointmentId != null && appointmentIds.Contains(m.AppointmentId) && accountIds.Contains(m.CustomerAccountId) && businessIds.Contains(m.BusinessId))
                .Select(m => new { m.Id, m.AppointmentId, m.CustomerAccountId, m.CreatedAt }).ToListAsync())
            .GroupBy(m => (m.AppointmentId, m.CustomerAccountId))
            .Select(g => g.OrderBy(m => m.CreatedAt).ThenBy(m => m.Id, StringComparer.Ordinal).Last().Id).ToHashSet();
        var offers = forOwner ? [] : (await db.WaitlistEntries
                .Where(w => appointmentIds.Contains(w.AppointmentId) && accountIds.Contains(w.CustomerAccountId) && w.Status == WaitlistEntryStatus.NOTIFIED)
                .Select(w => w.AppointmentId).ToListAsync()).ToHashSet();

        foreach (var m in notices)
        {
            var (customerSide, ownerSide) = Texts[m.Kind!];
            var side = forOwner ? ownerSide : customerSide;
            var d = details[m.Id];
            var business = businesses[m.BusinessId];
            items.TryGetValue(d.ItemId, out var item);
            appointments.TryGetValue(m.AppointmentId!, out var appointment);
            // An offered time is still the booking of whoever had it before: never shown as theirs.
            var mine = appointment is not null && m.Kind != "slotOpen" && appointment.Customer.CustomerAccountId == m.AccountId;
            var customerName = mine ? ActivityDetailExtensions.FullName(appointment!.Customer.Name, appointment.Customer.FamilyName) : names[m.AccountId];

            var service = lang switch { "AR" => item?.NameAr, "HE" => item?.NameHe, _ => item?.NameEn };
            var args = new Dictionary<string, string>
            {
                ["businessName"] = business.Name, ["customerName"] = customerName,
                ["service"] = string.IsNullOrWhiteSpace(service) ? item?.NameEn ?? "" : service,
                ["date"] = PushService.ShortDate(d.Date), ["time"] = d.Time,
                ["oldDate"] = d.OldDate is null ? "" : PushService.ShortDate(d.OldDate), ["oldTime"] = d.OldTime ?? "",
            };
            var text = I18nService.T(lang, side.Text, args);
            if (d.Dates is { Count: > 0 }) text += "\n" + string.Join(", ", d.Dates.Select(PushService.ShortDate));
            // The owner's own "after booking" words (Settings, chatbot final message).
            if (m.Kind == "booked" && !forOwner && business.ResolveChatbotFinalMessage(lang) is { } own && !string.IsNullOrWhiteSpace(own))
                text += "\n\n" + I18nService.Fill(own, new Dictionary<string, string>(args) { ["date"] = d.Date });

            var actions = new List<string>();
            string? url = null;
            var over = false;
            var starts = DateTime.Parse(d.Date).Add(TimeSpan.Parse(d.Time));
            if (m.Kind == "slotOpen")
            {
                if (forOwner) { }
                else if (offers.Contains(m.AppointmentId!) && starts > AppClock.Now)
                {
                    actions.Add("take");
                    url = $"/{business.Slug}/book?itemId={d.ItemId}&date={d.Date}&time={d.Time}";
                }
                else over = true;
            }
            else if (mine && newest.Contains(m.Id))
            {
                var on = appointment!.Status == AppointmentStatus.CONFIRMED && starts > AppClock.Now
                    && appointment.Date.ToString("yyyy-MM-dd") == d.Date && appointment.StartTime == d.Time;
                if (forOwner)
                {
                    if (on && appointment.PendingCancellationApproval) actions.Add("decide");
                }
                else if (on && !appointment.PendingCancellationApproval && !Ended.Contains(m.Kind!) && m.Kind != "ownerBookedSeries")
                {
                    if (m.Kind is "reminderTomorrow" or "reminderSoon" && appointment.AttendanceStatus != AttendanceQuestion.Confirmed) actions.Add("coming");
                    if (item?.IsBookable == true) actions.Add("move");
                    actions.Add("cancel");
                }
                else if (Ended.Contains(m.Kind!) && item is { IsBookable: true, IsActive: true })
                {
                    actions.Add("again");
                    url = $"/{business.Slug}/book?itemId={d.ItemId}";
                }
            }
            result[m.Id] = (text, new(m.Kind!, I18nService.T(lang, side.Title), mine ? m.AppointmentId : null, actions, url, over));
        }
        return result;
    }

    private static async Task<Dictionary<string, (string Text, AppChatNoticeDto Notice)>> RenderTalksAsync(AppDbContext db, List<Source> notices, bool forOwner, string lang)
    {
        var result = new Dictionary<string, (string, AppChatNoticeDto)>();
        if (notices.Count == 0) return result;
        var businessIds = notices.Select(m => m.BusinessId).Distinct().ToList();
        var accountIds = notices.Select(m => m.AccountId).Distinct().ToList();
        var businesses = await db.Businesses.Where(b => businessIds.Contains(b.Id)).Select(b => new { b.Id, b.Name, b.Slug }).ToDictionaryAsync(b => b.Id);
        var names = (await db.CustomerAccounts.Where(a => accountIds.Contains(a.Id)).Select(a => new { a.Id, a.Name, a.FamilyName }).ToListAsync())
            .ToDictionary(a => a.Id, a => ActivityDetailExtensions.FullName(a.Name, a.FamilyName));
        var listed = notices.Where(m => m.Kind == "talkEndedServices").Select(m => m.BusinessId).Distinct().ToList();
        var services = forOwner || listed.Count == 0 ? [] : await db.Items.Where(i => listed.Contains(i.BusinessId) && i.IsActive && i.IsBookable)
            .Select(i => new { i.BusinessId, i.NameEn, i.NameAr, i.NameHe }).ToListAsync();

        foreach (var m in notices)
        {
            var business = businesses[m.BusinessId];
            var key = TalkKey(m.Kind!) + (forOwner ? "Owner" : "");
            var args = new Dictionary<string, string> { ["businessName"] = business.Name, ["customerName"] = names[m.AccountId] };
            var text = I18nService.T(lang, key, args);
            if (m.Kind == "talkEndedServices")
                foreach (var name in services.Where(s => s.BusinessId == m.BusinessId)
                    .Select(s => lang switch { "AR" => s.NameAr, "HE" => s.NameHe, _ => s.NameEn } is { Length: > 0 } n ? n : s.NameEn)
                    .Order(StringComparer.CurrentCultureIgnoreCase))
                    text += $"\n• {name}";
            // Instead of talking, the customer can book.
            var book = !forOwner && (m.Kind is "talkDeclined" or "talkEnded" or "talkEndedServices");
            result[m.Id] = (text, new(m.Kind!, I18nService.T(lang, $"{key}.title"), null, book ? ["book"] : [], book ? $"/{business.Slug}/book" : null, false));
        }
        return result;
    }
}
