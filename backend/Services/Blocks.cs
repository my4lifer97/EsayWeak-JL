using BarberSaas.Api.Data;
using BarberSaas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Services;

// What an owner's block (AppChatBlock) means, in one place (owner, 2027-01-01). For the blocked customer the
// business is closed: no booking, moving, waiting list, messages, notes, comments, likes or following, and it is left out
// of their lists and feed. They get the same words as for a business that takes no bookings or messages, never that
// they were blocked. What they booked before stays and they can cancel it, they can still review a visit, and the
// owner can still book for them. Nothing is deleted, so unblocking brings everything back.
public static class Blocks
{
    public const string NoBookings = "This business isn't taking online bookings right now";

    public static Task<bool> IsBlockedAsync(this AppDbContext db, string businessId, string? accountId) =>
        accountId is null ? Task.FromResult(false) : db.AppChatBlocks.AnyAsync(b => b.BusinessId == businessId && b.CustomerAccountId == accountId);

    // For WhatsApp and for a booking not tied to an account: the account with that phone number.
    public static Task<bool> IsBlockedPhoneAsync(this AppDbContext db, string businessId, string phone) =>
        db.AppChatBlocks.AnyAsync(b => b.BusinessId == businessId && db.CustomerAccounts.Any(a => a.Id == b.CustomerAccountId && a.Phone == phone));

    public static IQueryable<Business> NotBlocking(this IQueryable<Business> businesses, AppDbContext db, string? accountId) =>
        accountId is null ? businesses : businesses.Where(b => !db.AppChatBlocks.Any(x => x.BusinessId == b.Id && x.CustomerAccountId == accountId));

    public static async Task<HashSet<string>> BlockedByAsync(this AppDbContext db, string accountId) =>
        (await db.AppChatBlocks.Where(b => b.CustomerAccountId == accountId).Select(b => b.BusinessId).ToListAsync()).ToHashSet();
}
