using System.Security.Claims;
using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

// A customer deleting their own account (Google Play requires in-app account deletion for apps
// that create accounts). Removes what belongs to the customer: the account, follows, reviews, likes, comments,
// waitlist entries, app chats, their activity rows and login codes/links. What a business keeps as
// its own records stays: its Customer row (detached from the account), appointments and WhatsApp chats.
// Signing in again with the same phone later starts a new, empty account.
[ApiController]
[Route("api/customer/account")]
[Authorize(Policy = "CustomerOnly")]
public class CustomerAccountController(AppDbContext db, ReviewService reviews, ILogger<CustomerAccountController> log) : ControllerBase
{
    // Not logged by ActivityLogFilter: its row would point at the account this just deleted.
    [HttpDelete]
    [SkipActivityLog]
    public async Task<IActionResult> DeleteAccount()
    {
        // Support looking inside a customer's account must never be able to delete it.
        if (User.FindFirst("impersonatedBy") is not null)
            return StatusCode(StatusCodes.Status403Forbidden, new { error = "This can't be done while logged in as the customer." });

        var accountId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        var account = await db.CustomerAccounts.FirstOrDefaultAsync(a => a.Id == accountId);
        if (account is null) return Unauthorized(new { error = "Please sign in again." });

        await using var tx = await db.Database.BeginTransactionAsync();

        var reviewedBusinessIds = await db.Reviews.Where(r => r.CustomerAccountId == accountId)
            .Select(r => r.BusinessId).Distinct().ToListAsync();
        await db.Reviews.Where(r => r.CustomerAccountId == accountId).ExecuteDeleteAsync();
        await db.Follows.Where(f => f.CustomerAccountId == accountId).ExecuteDeleteAsync();
        await db.PostLikes.Where(l => l.CustomerAccountId == accountId).ExecuteDeleteAsync();
        await db.PostComments.Where(c => c.CustomerAccountId == accountId).ExecuteDeleteAsync();
        await db.WaitlistEntries.Where(w => w.CustomerAccountId == accountId).ExecuteDeleteAsync();
        await db.ActivityLogs.Where(l => l.CustomerAccountId == accountId).ExecuteDeleteAsync();
        await db.Customers.Where(c => c.CustomerAccountId == accountId)
            .ExecuteUpdateAsync(u => u.SetProperty(c => c.CustomerAccountId, (string?)null).SetProperty(c => c.OwnerNotes, (string?)null));
        await db.CustomerOtps.Where(o => o.Phone == account.Phone).ExecuteDeleteAsync();
        await db.WhatsAppBookingTokens.Where(t => t.Phone == account.Phone).ExecuteDeleteAsync();
        // The app chats go too, with the files in them (the messages alone would leave the files behind).
        var chatFileIds = await db.AppChatMessages.Where(m => m.CustomerAccountId == accountId && m.AttachmentId != null)
            .Select(m => m.AttachmentId!).ToListAsync();
        await db.AppChatMessages.Where(m => m.CustomerAccountId == accountId).ExecuteDeleteAsync();
        await db.AppChatBlocks.Where(t => t.CustomerAccountId == accountId).ExecuteDeleteAsync();
        await db.ChatAttachments.Where(a => chatFileIds.Contains(a.Id)).ExecuteDeleteAsync();
        await db.CustomerAccounts.Where(a => a.Id == accountId).ExecuteDeleteAsync();

        foreach (var businessId in reviewedBusinessIds)
            await reviews.RecomputeAggregate(businessId);
        await db.SaveChangesAsync();
        await tx.CommitAsync();

        log.LogInformation("Customer account {AccountId} deleted by its owner", accountId);
        return NoContent();
    }
}
