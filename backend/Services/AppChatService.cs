using BarberSaas.Api.Data;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Services;

public record AppChatAttachmentDto(string Id, string FileName, string ContentType);
public record AppChatMessageDto(string Id, bool FromOwner, string Text, bool IsRead, DateTime CreatedAt, AppChatAttachmentDto? Attachment);
public record AppChatPageDto(List<AppChatMessageDto> Messages, bool HasOlder);

// The mobile app's direct chat (AppChatMessage), shared by the customer's and the owner's
// controllers so both sides read, send and mark read by the same rules.
public class AppChatService(AppDbContext db, RequestQuota quota, IConfiguration config)
{
    public const int PageSize = 50;

    private int MessagesPerMinute => config.GetValue("AppChat:MessagesPerMinute", 20);

    public IQueryable<AppChatMessage> Conversation(string businessId, string customerAccountId) =>
        db.AppChatMessages.Where(m => m.BusinessId == businessId && m.CustomerAccountId == customerAccountId);

    // The latest PageSize messages, oldest first, or the PageSize before `before` (a message id).
    // Null when `before` isn't a message of this conversation.
    public async Task<AppChatPageDto?> GetPageAsync(string businessId, string customerAccountId, string? before)
    {
        var query = Conversation(businessId, customerAccountId);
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
                m.Attachment == null ? null : new AppChatAttachmentDto(m.Attachment.Id, m.Attachment.FileName, m.Attachment.ContentType)))
            .ToListAsync();
        var hasOlder = messages.Count > PageSize;
        if (hasOlder) messages.RemoveAt(PageSize);
        messages.Reverse();
        return new AppChatPageDto(messages, hasOlder);
    }

    // Marks what the other side wrote as read.
    public Task<int> MarkReadAsync(string businessId, string customerAccountId, bool byOwner) =>
        Conversation(businessId, customerAccountId).Where(m => m.FromOwner != byOwner && !m.IsRead)
            .ExecuteUpdateAsync(u => u.SetProperty(m => m.IsRead, true));

    // Saves a message and returns the error to answer, if any.
    public async Task<(int Status, string Error)?> SendAsync(string businessId, string customerAccountId, bool fromOwner, string? rawText, IFormFile? file = null)
    {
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
        // Answering means having read what came before.
        await MarkReadAsync(businessId, customerAccountId, byOwner: fromOwner);
        return null;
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
