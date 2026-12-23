using System.Security.Claims;
using BarberSaas.Api.Data;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

public record PushDeviceRequest(string? Token, string? Language);

// Phones that get the mobile app's notifications (PushDevice). Each side registers its own phone
// after signing in and removes it before signing out.
[ApiController]
public class PushDevicesController(AppDbContext db) : ControllerBase
{
    private const int MaxTokenChars = 4096;
    private const int MaxDevices = 20;

    private string UserId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    [HttpPost("api/customer/push-devices"), Authorize(Policy = "CustomerOnly"), SkipActivityLog]
    public Task<IActionResult> AddCustomer([FromBody] PushDeviceRequest req) => Add(req, null, UserId);

    [HttpPost("api/customer/push-devices/remove"), Authorize(Policy = "CustomerOnly"), SkipActivityLog]
    public Task<IActionResult> RemoveCustomer([FromBody] PushDeviceRequest req) => Remove(req, null, UserId);

    [HttpPost("api/admin/push-devices"), Authorize(Policy = "BusinessOnly"), SkipActivityLog]
    public Task<IActionResult> AddOwner([FromBody] PushDeviceRequest req) => Add(req, UserId, null);

    [HttpPost("api/admin/push-devices/remove"), Authorize(Policy = "BusinessOnly"), SkipActivityLog]
    public Task<IActionResult> RemoveOwner([FromBody] PushDeviceRequest req) => Remove(req, UserId, null);

    private async Task<IActionResult> Add(PushDeviceRequest req, string? businessId, string? accountId)
    {
        // The platform's team looking at someone's account must not get that person's notices.
        if (User.FindFirst("impersonatedBy") is not null) return Forbid();
        var token = req.Token?.Trim() ?? "";
        if (token.Length is 0 or > MaxTokenChars || token.Contains('\0') || req.Language is not ("EN" or "AR" or "HE"))
            return BadRequest(new { error = "Invalid request" });

        // The phone belongs to whoever signed in last on that side, never to two people at once.
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.PushDevices.Where(d => d.Token == token && (businessId != null ? d.BusinessId != null : d.CustomerAccountId != null)).ExecuteDeleteAsync();
        var old = await db.PushDevices.Where(d => businessId != null ? d.BusinessId == businessId : d.CustomerAccountId == accountId)
            .OrderByDescending(d => d.UpdatedAt).Skip(MaxDevices - 1).Select(d => d.Id).ToListAsync();
        if (old.Count > 0) await db.PushDevices.Where(d => old.Contains(d.Id)).ExecuteDeleteAsync();
        db.PushDevices.Add(new PushDevice { Token = token, BusinessId = businessId, CustomerAccountId = accountId, Language = req.Language });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { ok = true });
    }

    private async Task<IActionResult> Remove(PushDeviceRequest req, string? businessId, string? accountId)
    {
        await db.PushDevices.Where(d => d.Token == req.Token && (businessId != null ? d.BusinessId == businessId : d.CustomerAccountId == accountId))
            .ExecuteDeleteAsync();
        return Ok(new { ok = true });
    }
}
