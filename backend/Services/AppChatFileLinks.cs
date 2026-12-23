using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;

namespace BarberSaas.Api.Services;

// Addresses of chat files that work without a sign-in, for a few minutes (AppChatFilesController).
public class AppChatFileLinks(IDataProtectionProvider protection)
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(5);
    private readonly ITimeLimitedDataProtector protector = protection.CreateProtector("AppChatFileLinks").ToTimeLimitedDataProtector();

    public string Path(string attachmentId) => $"/api/chat-files/{protector.Protect(attachmentId, Lifetime)}";

    // Null for an address that was changed or is too old.
    public string? AttachmentId(string key)
    {
        try { return protector.Unprotect(key); }
        catch (CryptographicException) { return null; }
    }
}
