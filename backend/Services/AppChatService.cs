using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Services;

public record AppChatAttachmentDto(string Id, string FileName, string ContentType);
public record AppChatMessageDto(string Id, bool FromOwner, string Text, bool IsRead, DateTime CreatedAt, AppChatAttachmentDto? Attachment, AppChatNoticeDto? Notice = null);
// Talk: "none", "asked" (the owner hasn't answered the request) or "open" (both can write).
// MayAsk: false when the owner doesn't take requests to talk (Business.ChatbotInquiryEnabled).
public record AppChatPageDto(List<AppChatMessageDto> Messages, bool HasOlder, string Talk, bool MayAsk);

// The mobile app's direct chat (AppChatMessage), shared by the customer's and the owner's
// controllers so both sides read, send and mark read by the same rules.
public class AppChatService(AppDbContext db, RequestQuota quota, PushService push, NotificationOutbox outbox, IConfiguration config)
{
    public const int PageSize = 50;

    private int MessagesPerMinute => config.GetValue("AppChat:MessagesPerMinute", 20);

    public IQueryable<AppChatMessage> Conversation(string businessId, string customerAccountId) =>
        db.AppChatMessages.Where(m => m.BusinessId == businessId && m.CustomerAccountId == customerAccountId);

    // What the chat shows: what people wrote, and who asked to talk or ended the chat. What happened
    // to a booking is only on Notifications.
    public static IQueryable<AppChatMessage> InChat(IQueryable<AppChatMessage> messages) =>
        messages.Where(m => m.Kind == null || AppChatNotices.Talks.Contains(m.Kind));

    // The latest PageSize messages, oldest first, or the PageSize before `before` (a message id).
    // Null when `before` isn't a message of this conversation.
    public async Task<AppChatPageDto?> GetPageAsync(string businessId, string customerAccountId, string? before, bool forOwner, string lang)
    {
        var query = InChat(Conversation(businessId, customerAccountId));
        if (!string.IsNullOrEmpty(before))
        {
            var cursor = await query.Where(m => m.Id == before).Select(m => new { m.CreatedAt, m.Id }).FirstOrDefaultAsync();
            if (cursor is null) return null;
            query = query.Where(m => m.CreatedAt < cursor.CreatedAt
                || (m.CreatedAt == cursor.CreatedAt && string.Compare(m.Id, cursor.Id) < 0));
        }
        // Projected: an attachment's bytes stay in the database until it is opened.
        var rows = await query.OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id).Take(PageSize + 1)
            .Select(m => new
            {
                Message = new AppChatMessageDto(m.Id, m.FromOwner, m.Text, m.IsRead, m.CreatedAt,
                    m.Attachment == null ? null : new AppChatAttachmentDto(m.Attachment.Id, m.Attachment.FileName, m.Attachment.ContentType), null),
                m.Kind, m.AppointmentId, m.Details,
            })
            .ToListAsync();
        var hasOlder = rows.Count > PageSize;
        if (hasOlder) rows.RemoveAt(PageSize);
        rows.Reverse();
        var notices = await AppChatNotices.RenderAsync(db,
            rows.Select(r => new AppChatNotices.Source(r.Message.Id, businessId, customerAccountId, r.Kind, r.AppointmentId, r.Details)).ToList(), forOwner, lang);
        return new AppChatPageDto(rows.Select(r => notices.TryGetValue(r.Message.Id, out var n)
            ? r.Message with { Text = n.Text, Notice = n.Notice } : r.Message).ToList(), hasOlder,
            await TalkAsync(businessId, customerAccountId), await MayAskAsync(businessId));
    }

    // ─── Asking to talk ─────────────────────────────────────────────────────

    private const int AsksPerHour = 5;

    // One switch for the app's chat and for asking the owner a question on WhatsApp.
    private Task<bool> MayAskAsync(string businessId) => db.Businesses.AnyAsync(b => b.Id == businessId && b.ChatbotInquiryEnabled);

    public static string TalkState(AppChatTalk? talk) =>
        talk is null ? "none" : talk.OpenUntil is null ? "asked" : talk.OpenUntil > DateTime.UtcNow ? "open" : "none";

    // Lists put who waits for an answer first, then open chats, then the rest.
    public static int TalkOrder(string talk) => talk switch { "asked" => 0, "open" => 1, _ => 2 };

    private IQueryable<AppChatTalk> Talk(string businessId, string customerAccountId) =>
        db.AppChatTalks.Where(t => t.BusinessId == businessId && t.CustomerAccountId == customerAccountId);

    private async Task<string> TalkAsync(string businessId, string customerAccountId) =>
        TalkState(await Talk(businessId, customerAccountId).AsNoTracking().FirstOrDefaultAsync());

    // The customer asks to talk. Asking twice, or while the chat is open, changes nothing.
    public async Task<(int Status, string Error)?> AskAsync(string businessId, string customerAccountId)
    {
        if (await TalkAsync(businessId, customerAccountId) != "none") return null;
        if (!await MayAskAsync(businessId)) return (409, "This business doesn't take messages in the app");
        if (!quota.TryTake($"app-talk|{businessId}|{customerAccountId}", AsksPerHour, TimeSpan.FromHours(1)).Allowed)
            return (429, "You've asked a few times already. Please try again later.");

        var now = DateTime.UtcNow;
        var again = await Talk(businessId, customerAccountId).Where(t => t.OpenUntil != null && t.OpenUntil <= now)
            .ExecuteUpdateAsync(u => u.SetProperty(t => t.AskedAt, now).SetProperty(t => t.OpenUntil, (DateTime?)null));
        if (again == 0) db.AppChatTalks.Add(new AppChatTalk { BusinessId = businessId, CustomerAccountId = customerAccountId, AskedAt = now });
        AddNotice("talkAsked", fromOwner: false, businessId, customerAccountId);
        try { await db.SaveChangesAsync(); }
        // Asked twice at the same moment: the other one is in.
        catch (DbUpdateException) when (again == 0) { return null; }
        await TellOwnerAsync(businessId, customerAccountId);
        return null;
    }

    // The owner approves or declines the request.
    public async Task<(int Status, string Error)?> AnswerAsync(string businessId, string customerAccountId, bool approve)
    {
        var waiting = Talk(businessId, customerAccountId).Where(t => t.OpenUntil == null);
        var until = DateTime.UtcNow.Add(ServiceListPrompt.InquiryStateLifetime);
        var changed = approve
            ? await waiting.ExecuteUpdateAsync(u => u.SetProperty(t => t.OpenUntil, until))
            : await waiting.ExecuteDeleteAsync();
        if (changed == 0) return (409, "This request is no longer waiting");
        await NoticeAsync(approve ? "talkOpened" : "talkDeclined", fromOwner: true, businessId, customerAccountId);
        await MarkReadAsync(businessId, customerAccountId, byOwner: true);
        return null;
    }

    // Either side ends an open chat, or the customer takes the request back. sendServices: the
    // owner's "finish and send the services list".
    public async Task<(int Status, string Error)?> EndAsync(string businessId, string customerAccountId, bool byOwner, bool sendServices = false)
    {
        var state = await TalkAsync(businessId, customerAccountId);
        if (state == "none" || (state == "asked" && byOwner)) return (409, "This chat has ended");
        if (await Talk(businessId, customerAccountId).Where(t => (t.OpenUntil == null) == (state == "asked")).ExecuteDeleteAsync() == 0)
            return (409, "This chat has ended");
        await NoticeAsync(state == "asked" ? "talkWithdrawn" : sendServices ? "talkEndedServices" : "talkEnded", byOwner, businessId, customerAccountId);
        await MarkReadAsync(businessId, customerAccountId, byOwner);
        // A request taken back is nothing the owner still has to look at.
        if (state == "asked") await MarkReadAsync(businessId, customerAccountId, byOwner: true);
        return null;
    }

    // The owner switched talking off: open chats end and requests are declined.
    public async Task CloseAllAsync(string businessId)
    {
        foreach (var talk in await db.AppChatTalks.AsNoTracking().Where(t => t.BusinessId == businessId).ToListAsync())
        {
            var state = TalkState(talk);
            await Talk(businessId, talk.CustomerAccountId).ExecuteDeleteAsync();
            if (state == "none") continue;
            await NoticeAsync(state == "open" ? "talkEnded" : "talkDeclined", fromOwner: true, businessId, talk.CustomerAccountId);
            await MarkReadAsync(businessId, talk.CustomerAccountId, byOwner: true);
        }
    }

    private void AddNotice(string kind, bool fromOwner, string businessId, string customerAccountId) =>
        db.AppChatMessages.Add(new AppChatMessage { BusinessId = businessId, CustomerAccountId = customerAccountId, FromOwner = fromOwner, Kind = kind });

    private async Task NoticeAsync(string kind, bool fromOwner, string businessId, string customerAccountId)
    {
        AddNotice(kind, fromOwner, businessId, customerAccountId);
        await db.SaveChangesAsync();
        if (!fromOwner || !push.Enabled) return;
        var from = await db.Businesses.Where(b => b.Id == businessId).Select(b => new { b.Name, b.Slug }).FirstAsync();
        var key = AppChatNotices.TalkKey(kind);
        push.ToCustomer(customerAccountId, new(lang => I18nService.T(lang, $"{key}.title"),
            lang => I18nService.T(lang, key, new() { ["businessName"] = from.Name }), $"/account/chats/{from.Slug}"));
    }

    // On the phone, and where the owner chose to hear about questions (the Inquiry settings).
    private async Task TellOwnerAsync(string businessId, string customerAccountId)
    {
        var business = await db.Businesses.AsNoTracking().FirstAsync(b => b.Id == businessId);
        var from = await db.CustomerAccounts.Where(a => a.Id == customerAccountId).Select(a => new { a.Name, a.FamilyName, a.Phone }).FirstAsync();
        var name = ActivityDetailExtensions.FullName(from.Name, from.FamilyName);
        string Title(string lang) => I18nService.T(lang, "chat.talkAskedOwner.title");
        string Text(string lang) => I18nService.T(lang, "chat.talkAskedOwner", new() { ["customerName"] = name });
        push.ToOwner(businessId, new(Title, Text, $"/admin/app-chats/{customerAccountId}"));

        var ownLang = business.Language.ToString();
        var emailTo = string.IsNullOrWhiteSpace(business.InquiryEmail) ? business.Email : business.InquiryEmail;
        if (business.InquiryNotifyViaEmail && !string.IsNullOrWhiteSpace(emailTo))
            outbox.AddOwnerEmail(emailTo, $"{Title(ownLang)} — {business.Name}", $"{Text(ownLang)}\n{from.Phone}", $"email about a request to talk for business {businessId}");
        var whatsAppTo = string.IsNullOrWhiteSpace(business.InquiryWhatsAppNumber) ? business.Phone : business.InquiryWhatsAppNumber;
        if (business.InquiryNotifyViaWhatsApp && !string.IsNullOrWhiteSpace(whatsAppTo))
            outbox.AddOwnerWhatsApp(business, whatsAppTo, $"{Text(ownLang)}\n{from.Phone}", $"WhatsApp about a request to talk for business {businessId}");
    }

    private const int NoticesShown = 50;

    // ChatId: how this side names the conversation (business slug, or the customer's account).
    // Actions: what this side can still do about it (AppChatNoticeDto).
    public record NoticeDto(string Id, string ChatId, string Name, string? Logo, string Kind, string Title, string Text,
        DateTime CreatedAt, bool IsNew, string? AppointmentId, string? Url, bool Over, List<string> Actions);

    // What this side is told about bookings, from every conversation; the rest is InChat. A customer also sees
    // the confirmations of what they did themselves; an owner only what customers did.
    private IQueryable<AppChatMessage> Notices(string? businessId, string? accountId) => businessId is null
        ? db.AppChatMessages.Where(m => m.CustomerAccountId == accountId && m.Kind != null && !AppChatNotices.Talks.Contains(m.Kind))
        : db.AppChatMessages.Where(m => m.BusinessId == businessId && m.Kind != null && !m.FromOwner && !AppChatNotices.Talks.Contains(m.Kind));

    public async Task<List<NoticeDto>> NoticesAsync(string? businessId, string? accountId, string lang)
    {
        var forOwner = businessId is not null;
        var rows = await Notices(businessId, accountId).OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id).Take(NoticesShown)
            .Select(m => new
            {
                m.Id, m.BusinessId, m.CustomerAccountId, m.Kind, m.AppointmentId, m.Details, m.CreatedAt, IsNew = m.FromOwner != forOwner && !m.IsRead,
                m.Business.Slug, Business = m.Business.Name, m.Business.Logo, m.CustomerAccount.Name, m.CustomerAccount.FamilyName,
            }).ToListAsync();
        var texts = await AppChatNotices.RenderAsync(db,
            rows.Select(r => new AppChatNotices.Source(r.Id, r.BusinessId, r.CustomerAccountId, r.Kind, r.AppointmentId, r.Details)).ToList(), forOwner, lang);
        return rows.Where(r => texts.ContainsKey(r.Id)).Select(r =>
        {
            var (text, n) = texts[r.Id];
            return forOwner
                ? new NoticeDto(r.Id, r.CustomerAccountId, ActivityDetailExtensions.FullName(r.Name, r.FamilyName), null, n.Kind, n.Title, text, r.CreatedAt, r.IsNew, n.AppointmentId, n.Url, n.Over, n.Actions)
                : new NoticeDto(r.Id, r.Slug, r.Business, r.Logo, n.Kind, n.Title, text, r.CreatedAt, r.IsNew, n.AppointmentId, n.Url, n.Over, n.Actions);
        }).ToList();
    }

    public Task<int> CountNewNoticesAsync(string? businessId, string? accountId) =>
        Notices(businessId, accountId).CountAsync(m => m.FromOwner != (businessId != null) && !m.IsRead);

    public Task<int> MarkNoticesReadAsync(string? businessId, string? accountId) =>
        Notices(businessId, accountId).Where(m => m.FromOwner != (businessId != null) && !m.IsRead)
            .ExecuteUpdateAsync(u => u.SetProperty(m => m.IsRead, true));

    // The latest message of each conversation, as this side reads it. `mine`: only messages InChat.
    public async Task<List<LastMessage>> LastAsync(IQueryable<AppChatMessage> mine, bool forOwner, string lang)
    {
        var rows = await mine.GroupBy(m => new { m.BusinessId, m.CustomerAccountId })
            .Select(g => g.OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id)
                .Select(m => new { m.Id, m.BusinessId, m.CustomerAccountId, m.Text, m.FromOwner, m.AttachmentId, m.Kind, m.AppointmentId, m.Details }).First())
            .ToListAsync();
        var notices = await AppChatNotices.RenderAsync(db,
            rows.Select(r => new AppChatNotices.Source(r.Id, r.BusinessId, r.CustomerAccountId, r.Kind, r.AppointmentId, r.Details)).ToList(), forOwner, lang);
        return rows.Select(r => new LastMessage(r.BusinessId, r.CustomerAccountId,
            TextCut.Cut(notices.TryGetValue(r.Id, out var n) ? $"{n.Notice.Title} · {n.Text}" : r.Text, 200), r.FromOwner, r.AttachmentId != null)).ToList();
    }

    public record LastMessage(string BusinessId, string CustomerAccountId, string Text, bool FromOwner, bool HasFile);

    // Marks what the other side wrote as read. Notifications stay new until they are seen there.
    public Task<int> MarkReadAsync(string businessId, string customerAccountId, bool byOwner) =>
        InChat(Conversation(businessId, customerAccountId)).Where(m => m.FromOwner != byOwner && !m.IsRead)
            .ExecuteUpdateAsync(u => u.SetProperty(m => m.IsRead, true));

    // Saves a message and returns the error to answer, if any.
    public async Task<(int Status, string Error)?> SendAsync(string businessId, string customerAccountId, bool fromOwner, string? rawText, IFormFile? file = null)
    {
        if (await TalkAsync(businessId, customerAccountId) != "open") return (409, "This chat isn't open");
        var text = (rawText ?? "").Replace("\0", "").Trim();
        if (!ChatFiles.HasVisibleText(text)) text = "";
        if (text.Length == 0 && file is null) return (400, "Write a message first");
        if (text.Length > ChatLog.MaxTextChars) return (400, "This message is too long");

        string? contentType = null;
        if (file is not null && (contentType = await ChatFiles.ValidateAsync(file)) is null) return (400, ChatFiles.Error);

        var sender = fromOwner ? $"b:{businessId}" : $"c:{customerAccountId}";
        if (!quota.TryTake($"app-chat|{sender}", MessagesPerMinute, TimeSpan.FromMinutes(1)).Allowed)
            return (429, "You're sending messages too fast. Please wait a moment.");

        ChatAttachment? attachment = null;
        if (file is not null)
        {
            // The same daily limits as customers' WhatsApp files: they fill the same database.
            if (!fromOwner && !await StorageAllowsAsync(businessId, customerAccountId, file.Length))
                return (429, "You've sent too many files today. Please try again tomorrow.");
            using var buffer = new MemoryStream();
            await file.CopyToAsync(buffer);
            attachment = new ChatAttachment
            {
                BusinessId = businessId, FileName = ChatFiles.SafeFileName(file.FileName), ContentType = contentType!, Data = buffer.ToArray(),
            };
            db.ChatAttachments.Add(attachment);
        }

        db.AppChatMessages.Add(new AppChatMessage
        {
            BusinessId = businessId, CustomerAccountId = customerAccountId, FromOwner = fromOwner, Text = text, AttachmentId = attachment?.Id,
        });
        await db.SaveChangesAsync();
        // The chat stays open for a day after its last message.
        var until = DateTime.UtcNow.Add(ServiceListPrompt.InquiryStateLifetime);
        await Talk(businessId, customerAccountId).Where(t => t.OpenUntil != null)
            .ExecuteUpdateAsync(u => u.SetProperty(t => t.OpenUntil, until));
        // Answering means having read what came before.
        await MarkReadAsync(businessId, customerAccountId, byOwner: fromOwner);
        if (push.Enabled) await NotifyOtherSideAsync(businessId, customerAccountId, fromOwner, text);
        return null;
    }

    private async Task NotifyOtherSideAsync(string businessId, string customerAccountId, bool fromOwner, string text)
    {
        Func<string, string> preview = text.Length > 0 ? _ => TextCut.Cut(text, 180) : lang => I18nService.T(lang, "push.photo");
        if (fromOwner)
        {
            var from = await db.Businesses.Where(b => b.Id == businessId).Select(b => new { b.Name, b.Slug }).FirstAsync();
            push.ToCustomer(customerAccountId, new(_ => from.Name, preview, $"/account/chats/{from.Slug}"));
        }
        else
        {
            var from = await db.CustomerAccounts.Where(a => a.Id == customerAccountId).Select(a => new { a.Name, a.FamilyName }).FirstAsync();
            push.ToOwner(businessId, new(_ => ActivityDetailExtensions.FullName(from.Name, from.FamilyName), preview, $"/admin/app-chats/{customerAccountId}"));
        }
    }

    private async Task<bool> StorageAllowsAsync(string businessId, string customerAccountId, long size)
    {
        var since = DateTime.UtcNow.AddDays(-1);
        var mine = await db.AppChatMessages
            .Where(m => m.CustomerAccountId == customerAccountId && !m.FromOwner && m.AttachmentId != null && m.CreatedAt > since)
            .Select(m => (long)m.Attachment!.Data.Length).ToListAsync();
        if (mine.Count >= ChatFiles.MaxInboundFilesPerCustomerPerDay || mine.Sum() + size > ChatFiles.MaxInboundBytesPerCustomerPerDay) return false;
        var business = await db.ChatAttachments.Where(a => a.BusinessId == businessId && a.CreatedAt > since).SumAsync(a => (long)a.Data.Length);
        return business + size <= ChatFiles.MaxInboundBytesPerBusinessPerDay;
    }

    // An attachment, only through a message of this conversation side.
    public Task<ChatAttachment?> FindAttachmentAsync(string attachmentId, string? businessId, string? customerAccountId) =>
        db.AppChatMessages
            .Where(m => m.AttachmentId == attachmentId
                && (businessId == null || m.BusinessId == businessId)
                && (customerAccountId == null || m.CustomerAccountId == customerAccountId))
            .Select(m => m.Attachment).FirstOrDefaultAsync();
}
