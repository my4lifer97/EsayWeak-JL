using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Services;

public record AppChatAttachmentDto(string Id, string FileName, string ContentType, long Size);
public record AppChatMessageDto(string Id, bool FromOwner, string Text, bool IsRead, DateTime CreatedAt, AppChatAttachmentDto? Attachment, AppChatNoticeDto? Notice = null);
// Talk: "open" when both sides can write, else "none" (the owner switched the chat off, or blocked
// this customer). MayAsk: false for a customer who can't write; they aren't told which of the two it is.
// Blocked is for the owner only.
public record AppChatPageDto(List<AppChatMessageDto> Messages, bool HasOlder, string Talk, bool MayAsk, bool Blocked);

// The mobile app's direct chat (AppChatMessage), shared by the customer's and the owner's
// controllers so both sides read, send and mark read by the same rules.
public class AppChatService(AppDbContext db, RequestQuota quota, PushService push, NotificationOutbox outbox, IConfiguration config, UploadScan scan)
{
    public const int PageSize = 50;
    // Keeps one pasted essay from bloating the table.
    public const int MaxTextChars = 4000;

    private int MessagesPerMinute => config.GetValue("AppChat:MessagesPerMinute", 20);

    public IQueryable<AppChatMessage> Conversation(string businessId, string customerAccountId) =>
        db.AppChatMessages.Where(m => m.BusinessId == businessId && m.CustomerAccountId == customerAccountId);

    // What the chat shows: what people wrote. What happened to a booking is only on Notifications.
    public static IQueryable<AppChatMessage> InChat(IQueryable<AppChatMessage> messages) => messages.Where(m => m.Kind == null);

    // The latest PageSize messages, oldest first, or the PageSize before `before` (a message id).
    // Null when `before` isn't a message of this conversation.
    public async Task<AppChatPageDto?> GetPageAsync(string businessId, string customerAccountId, string? before, bool forOwner)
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
        var messages = await query.OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id).Take(PageSize + 1)
            .Select(m => new AppChatMessageDto(m.Id, m.FromOwner, m.Text, m.IsRead, m.CreatedAt,
                m.Attachment == null ? null : new AppChatAttachmentDto(m.Attachment.Id, m.Attachment.FileName, m.Attachment.ContentType, m.Attachment.Data.Length), null))
            .ToListAsync();
        var hasOlder = messages.Count > PageSize;
        if (hasOlder) messages.RemoveAt(PageSize);
        messages.Reverse();
        var on = await IsOnAsync(businessId);
        var blocked = await Blocks(businessId, customerAccountId).AnyAsync();
        var open = on && !blocked;
        return new AppChatPageDto(messages, hasOlder, TalkState(open), forOwner ? on : open, forOwner && blocked);
    }

    // ─── Who may write ──────────────────────────────────────────────────────

    // Customers write whenever they like, without asking first (owner, 2026-12-31). The owner can switch
    // the chat off for everyone, with Business.ChatbotInquiryEnabled, or block one person.
    private Task<bool> IsOnAsync(string businessId) => db.Businesses.AnyAsync(b => b.Id == businessId && b.ChatbotInquiryEnabled);

    public static string TalkState(bool open) => open ? "open" : "none";

    private IQueryable<AppChatBlock> Blocks(string businessId, string customerAccountId) =>
        db.AppChatBlocks.Where(b => b.BusinessId == businessId && b.CustomerAccountId == customerAccountId);

    public async Task<HashSet<string>> BlockedAccountsAsync(string businessId) =>
        (await db.AppChatBlocks.Where(b => b.BusinessId == businessId).Select(b => b.CustomerAccountId).ToListAsync()).ToHashSet();

    // What a block stops: Services/Blocks.
    public async Task SetBlockedAsync(string businessId, string customerAccountId, bool blocked)
    {
        if (!blocked)
        {
            await Blocks(businessId, customerAccountId).ExecuteDeleteAsync();
            return;
        }
        if (!await Blocks(businessId, customerAccountId).AnyAsync())
        {
            db.AppChatBlocks.Add(new AppChatBlock { BusinessId = businessId, CustomerAccountId = customerAccountId });
            try { await db.SaveChangesAsync(); }
            // Blocked twice at the same moment: the other one is in.
            catch (DbUpdateException) { db.ChangeTracker.Clear(); }
        }
        // Nothing they wrote waits for an answer any more.
        await MarkReadAsync(businessId, customerAccountId, byOwner: true);
    }

    // The email and WhatsApp the owner chose for questions (the Inquiry settings): once when a customer
    // starts writing, not for every message.
    private static readonly TimeSpan QuietBeforeAlert = TimeSpan.FromDays(1);

    private async Task AlertOwnerAsync(string businessId, string customerAccountId, string text, string? contentType)
    {
        var business = await db.Businesses.AsNoTracking().FirstAsync(b => b.Id == businessId);
        var emailTo = string.IsNullOrWhiteSpace(business.InquiryEmail) ? business.Email : business.InquiryEmail;
        var whatsAppTo = string.IsNullOrWhiteSpace(business.InquiryWhatsAppNumber) ? business.Phone : business.InquiryWhatsAppNumber;
        var email = business.InquiryNotifyViaEmail && !string.IsNullOrWhiteSpace(emailTo);
        var whatsApp = business.InquiryNotifyViaWhatsApp && !string.IsNullOrWhiteSpace(whatsAppTo);
        if (!email && !whatsApp) return;

        var from = await db.CustomerAccounts.Where(a => a.Id == customerAccountId).Select(a => new { a.Name, a.FamilyName, a.Phone }).FirstAsync();
        var lang = business.Language.ToString();
        var body = $"{I18nService.T(lang, "chat.wroteOwner", new() { ["customerName"] = ActivityDetailExtensions.FullName(from.Name, from.FamilyName) })}\n"
            + $"{Preview(lang, text, contentType, 300)}\n{from.Phone}";
        if (email) outbox.AddOwnerEmail(emailTo!, $"{I18nService.T(lang, "chat.wroteOwner.title")} — {business.Name}", body, $"email about a chat message for business {businessId}");
        if (whatsApp) outbox.AddOwnerWhatsApp(business, whatsAppTo!, body, $"WhatsApp about a chat message for business {businessId}");
    }

    // The words of a message, or what was sent when it has none: "Photo", "Contact: Dana", "Location".
    private static string Preview(string lang, string text, string? contentType, int max)
    {
        if (AppChatMedia.Word(text, contentType) is not { } key) return TextCut.Cut(text, max);
        var word = I18nService.T(lang, key);
        return contentType == AppChatMedia.Contact && text.Length > 0 ? $"{word}: {TextCut.Cut(text.Split('\n')[0], max)}" : word;
    }

    private const int NoticesShown = 50;

    // ChatId: how this side names the conversation (business slug, or the customer's account).
    // Actions: what this side can still do about it (AppChatNoticeDto).
    public record NoticeDto(string Id, string ChatId, string Name, string? Logo, string Kind, string Title, string Text,
        DateTime CreatedAt, bool IsNew, string? AppointmentId, string? Url, bool Over, List<string> Actions);

    // What this side is told about bookings, from every conversation; the rest is InChat. A customer also sees
    // the confirmations of what they did themselves; an owner only what customers did.
    private IQueryable<AppChatMessage> Notices(string? businessId, string? accountId) => businessId is null
        ? AppChatNotices.Shown(db.AppChatMessages.Where(m => m.CustomerAccountId == accountId))
        : AppChatNotices.Shown(db.AppChatMessages.Where(m => m.BusinessId == businessId && !m.FromOwner));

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
        var notices = rows.Where(r => texts.ContainsKey(r.Id)).Select(r =>
        {
            var (text, n) = texts[r.Id];
            return forOwner
                ? new NoticeDto(r.Id, r.CustomerAccountId, ActivityDetailExtensions.FullName(r.Name, r.FamilyName), null, n.Kind, n.Title, text, r.CreatedAt, r.IsNew, n.AppointmentId, n.Url, n.Over, n.Actions)
                : new NoticeDto(r.Id, r.Slug, r.Business, r.Logo, n.Kind, n.Title, text, r.CreatedAt, r.IsNew, n.AppointmentId, n.Url, n.Over, n.Actions);
        }).ToList();
        return forOwner ? notices.Concat(await CommentNoticesAsync(businessId!, lang)).OrderByDescending(n => n.CreatedAt).Take(NoticesShown).ToList() : notices;
    }

    // What customers wrote under this business's posts. Read from the comments themselves, so one that is deleted
    // is gone here too; new until the owner opens Notifications (Business.CommentsSeenAt).
    private IQueryable<PostComment> Comments(string businessId) => db.PostComments.Where(c => c.Post.BusinessId == businessId && c.CustomerAccountId != null
        && !db.AppChatBlocks.Any(b => b.BusinessId == businessId && b.CustomerAccountId == c.CustomerAccountId));

    private Task<int> NewCommentsAsync(string businessId) => Comments(businessId).CountAsync(c => c.CreatedAt > c.Post.Business.CommentsSeenAt);

    private async Task<List<NoticeDto>> CommentNoticesAsync(string businessId, string lang) =>
        (await Comments(businessId).OrderByDescending(c => c.CreatedAt).ThenByDescending(c => c.Id).Take(NoticesShown)
            .Select(c => new { c.Id, c.PostId, c.Text, c.CreatedAt, AccountId = c.CustomerAccountId!, c.CustomerAccount!.Name, c.CustomerAccount.FamilyName, IsNew = c.CreatedAt > c.Post.Business.CommentsSeenAt })
            .ToListAsync())
        .Select(c => new NoticeDto(c.Id, c.AccountId, ActivityDetailExtensions.FullName(c.Name, c.FamilyName), null, "comment", I18nService.T(lang, "push.comment.title"),
            TextCut.Cut(c.Text, 200), c.CreatedAt, c.IsNew, null, CommentUrl(c.PostId), false, [])).ToList();

    public static string CommentUrl(string postId) => $"/admin/posts?comments={postId}";

    public async Task<int> CountNewNoticesAsync(string? businessId, string? accountId) =>
        await Notices(businessId, accountId).CountAsync(m => m.FromOwner != (businessId != null) && !m.IsRead)
        + (businessId is null ? 0 : await NewCommentsAsync(businessId));

    // The number on the app: messages in the chats and notifications together.
    public async Task<(int Count, int Notices)> UnreadAsync(string? businessId, string? accountId)
    {
        var notices = await CountNewNoticesAsync(businessId, accountId);
        var written = businessId is null
            ? db.AppChatMessages.Where(m => m.CustomerAccountId == accountId && m.FromOwner)
            : db.AppChatMessages.Where(m => m.BusinessId == businessId && !m.FromOwner);
        return (await InChat(written).CountAsync(m => !m.IsRead) + notices, notices);
    }

    public async Task MarkNoticesReadAsync(string? businessId, string? accountId)
    {
        await Notices(businessId, accountId).Where(m => m.FromOwner != (businessId != null) && !m.IsRead)
            .ExecuteUpdateAsync(u => u.SetProperty(m => m.IsRead, true));
        var now = DateTime.UtcNow;
        if (businessId is not null) await db.Businesses.Where(b => b.Id == businessId).ExecuteUpdateAsync(u => u.SetProperty(b => b.CommentsSeenAt, now));
    }

    // The latest message of each conversation. `mine`: only messages InChat.
    public async Task<List<LastMessage>> LastAsync(IQueryable<AppChatMessage> mine) =>
        (await mine.GroupBy(m => new { m.BusinessId, m.CustomerAccountId })
            .Select(g => g.OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id)
                .Select(m => new { m.BusinessId, m.CustomerAccountId, m.Text, m.FromOwner, m.AttachmentId, FileType = m.Attachment!.ContentType }).First())
            .ToListAsync())
        .Select(r => new LastMessage(r.BusinessId, r.CustomerAccountId, TextCut.Cut(r.Text, 200), r.FromOwner, r.AttachmentId != null, r.AttachmentId == null ? null : r.FileType)).ToList();

    public record LastMessage(string BusinessId, string CustomerAccountId, string Text, bool FromOwner, bool HasFile, string? FileType);

    // Marks what the other side wrote as read. Notifications stay new until they are seen there.
    public Task<int> MarkReadAsync(string businessId, string customerAccountId, bool byOwner) =>
        InChat(Conversation(businessId, customerAccountId)).Where(m => m.FromOwner != byOwner && !m.IsRead)
            .ExecuteUpdateAsync(u => u.SetProperty(m => m.IsRead, true));

    // Saves a message and returns the error to answer, if any.
    public async Task<(int Status, string Error)?> SendAsync(string businessId, string customerAccountId, bool fromOwner, string? rawText, IFormFile? file = null)
    {
        if (await Blocks(businessId, customerAccountId).AnyAsync())
            return (409, fromOwner ? "You blocked this customer. Unblock them to write." : "This business doesn't take messages in the app");
        if (!await IsOnAsync(businessId)) return (409, fromOwner ? "Talking with customers is off" : "This business doesn't take messages in the app");
        var text = (rawText ?? "").Replace("\0", "").Trim();
        if (!ChatFiles.HasVisibleText(text)) text = "";
        if (text.Length == 0 && file is null) return (400, "Write a message first");
        if (text.Length > MaxTextChars) return (400, "This message is too long");

        string? contentType = null;
        if (file is not null && (contentType = await AppChatMedia.ValidateAsync(file)) is null) return (400, AppChatMedia.Error);

        var sender = fromOwner ? $"b:{businessId}" : $"c:{customerAccountId}";
        if (!quota.TryTake($"app-chat|{sender}", MessagesPerMinute, TimeSpan.FromMinutes(1)).Allowed)
            return (429, "You're sending messages too fast. Please wait a moment.");

        ChatAttachment? attachment = null;
        if (file is not null)
        {
            if (!fromOwner && !await CustomerMaySendAsync(customerAccountId, file.Length))
                return (429, "You've sent too many files today. Please try again tomorrow.");
            // For both sides: every business's files fill the same database.
            if (!await BusinessHasRoomAsync(businessId, file.Length))
                return (429, "There is no room for more files in this chat right now. Please try again tomorrow.");
            var (clean, no) = await scan.TakeAsync(fromOwner ? $"business {businessId}" : $"customer {customerAccountId}", file);
            if (no is not null) return (no.Status, no.Error);
            using var buffer = new MemoryStream();
            await clean.CopyToAsync(buffer);
            attachment = new ChatAttachment
            {
                BusinessId = businessId, FileName = ChatFiles.SafeFileName(file.FileName), ContentType = contentType!, Data = buffer.ToArray(),
            };
            db.ChatAttachments.Add(attachment);
        }

        var quietSince = DateTime.UtcNow - QuietBeforeAlert;
        var starts = !fromOwner && !await InChat(Conversation(businessId, customerAccountId)).AnyAsync(m => m.CreatedAt > quietSince);
        db.AppChatMessages.Add(new AppChatMessage
        {
            BusinessId = businessId, CustomerAccountId = customerAccountId, FromOwner = fromOwner, Text = text, AttachmentId = attachment?.Id,
        });
        await db.SaveChangesAsync();
        // Answering means having read what came before.
        await MarkReadAsync(businessId, customerAccountId, byOwner: fromOwner);
        if (push.Enabled) await NotifyOtherSideAsync(businessId, customerAccountId, fromOwner, text, contentType);
        if (starts) await AlertOwnerAsync(businessId, customerAccountId, text, contentType);
        return null;
    }

    private async Task NotifyOtherSideAsync(string businessId, string customerAccountId, bool fromOwner, string text, string? contentType)
    {
        Func<string, string> preview = lang => Preview(lang, text, contentType, 180);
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

    private async Task<bool> CustomerMaySendAsync(string customerAccountId, long size)
    {
        var since = DateTime.UtcNow.AddDays(-1);
        var sent = await db.AppChatMessages
            .Where(m => m.CustomerAccountId == customerAccountId && !m.FromOwner && m.AttachmentId != null && m.CreatedAt > since)
            .Select(m => (long)m.Attachment!.Data.Length).ToListAsync();
        return sent.Count < AppChatMedia.MaxPerCustomerPerDay && sent.Sum() + size <= AppChatMedia.MaxBytesPerCustomerPerDay;
    }

    private async Task<bool> BusinessHasRoomAsync(string businessId, long size)
    {
        var since = DateTime.UtcNow.AddDays(-1);
        var files = db.ChatAttachments.Where(a => a.BusinessId == businessId);
        return await files.Where(a => a.CreatedAt > since).SumAsync(a => (long)a.Data.Length) + size <= ChatFiles.MaxInboundBytesPerBusinessPerDay
            && await files.SumAsync(a => (long)a.Data.Length) + size <= AppChatMedia.MaxBytesPerBusiness;
    }

    // An attachment, only through a message of this conversation side.
    public Task<ChatAttachment?> FindAttachmentAsync(string attachmentId, string? businessId, string? customerAccountId) =>
        db.AppChatMessages
            .Where(m => m.AttachmentId == attachmentId
                && (businessId == null || m.BusinessId == businessId)
                && (customerAccountId == null || m.CustomerAccountId == customerAccountId))
            .Select(m => m.Attachment).FirstOrDefaultAsync();
}
