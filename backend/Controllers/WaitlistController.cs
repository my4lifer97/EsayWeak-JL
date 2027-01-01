using System.Security.Claims;
using BarberSaas.Api.Data;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

[ApiController]
[Route("api/{slug}/waitlist")]
[Authorize(Policy = "CustomerOnly")]
public class WaitlistController(AppDbContext db, BookingRules bookingRules) : ControllerBase
{
    private string CustomerAccountId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    [HttpPost("{appointmentId}")]
    public async Task<IActionResult> Join(string slug, string appointmentId, [FromQuery] string? date = null, [FromQuery] string? startTime = null,
        [FromQuery] string? itemId = null)
    {
        var business = await db.Businesses.FirstOrDefaultAsync(b => b.Slug == slug && b.EmailVerified);
        if (business is null) return NotFound(new { error = "Not found" });
        if (!business.WaitlistEnabled) return BadRequest(new { error = "Waitlist is not enabled for this business" });
        if (!bookingRules.AcceptsBookings(business) || await db.IsBlockedAsync(business.Id, CustomerAccountId)) return StatusCode(403, new { error = Blocks.NoBookings });

        var appointment = await db.Appointments.Include(a => a.Customer)
            .FirstOrDefaultAsync(a => a.Id == appointmentId && a.BusinessId == business.Id);
        if (appointment is null) return NotFound(new { error = "Appointment not found" });
        // The slot the customer saw on the page. A join from a page loaded before the appointment
        // moved queued them for its new time while the old one stood free (QA run 4). Optional so
        // a page from the previous deploy still works.
        // The slot only has to still overlap the appointment, for the service the page was showing
        // (itemId): a 60-minute booking at 09:00 also shows as the booked 09:30 slot, and a gap-time
        // booking at 09:15 as the 09:00 one; requiring an exact start made both fail (QA run 6).
        var duration = itemId is null ? null
            : await db.Items.Where(i => i.Id == itemId && i.BusinessId == business.Id).Select(i => i.DurationMinutes).FirstOrDefaultAsync();
        if ((date is not null && appointment.Date.ToString("yyyy-MM-dd") != date)
            || (startTime is not null && !SlotStillCovered(startTime, duration, appointment)))
            return Conflict(new { error = "This time has changed. Please pick it again.", slotChanged = true });
        // Waiting for your own slot makes no sense -- the booking page offers the customer their
        // own appointment (add a note / change the time) instead.
        if (appointment.Customer.CustomerAccountId == CustomerAccountId)
            return BadRequest(new { error = "This is your own appointment" });
        // Nor for a slot their own booking already sits in, under another appointment (QA run 7).
        if (await db.Appointments.AnyAsync(a => a.BusinessId == business.Id && a.Date == appointment.Date && a.Id != appointment.Id
                && a.Status == AppointmentStatus.CONFIRMED && a.Customer.CustomerAccountId == CustomerAccountId
                && string.Compare(a.StartTime, appointment.EndTime) < 0 && string.Compare(a.EndTime, appointment.StartTime) > 0))
            return BadRequest(new { error = "This is your own appointment" });
        // One already under way never frees a slot anyone could still book (QA run 7).
        if (AppointmentStatusHelper.EffectiveStatus(appointment.Status, appointment.Date, appointment.EndTime) != "CONFIRMED"
            || WaitlistService.HasStarted(appointment))
            return Conflict(new { error = "This appointment is not currently booked" });

        var exists = await db.WaitlistEntries.AnyAsync(w => w.AppointmentId == appointmentId && w.CustomerAccountId == CustomerAccountId);
        if (exists) return Ok(new { ok = true });

        db.WaitlistEntries.Add(new WaitlistEntry { AppointmentId = appointmentId, BusinessId = business.Id, CustomerAccountId = CustomerAccountId });
        try
        {
            await db.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            // Same idempotency reasoning as FollowService.EnsureFollowed -- a race between the
            // exists-check above and this insert (double-submitted click) still ends at the
            // same desired state (a WaitlistEntry exists), so swallow rather than 500.
            db.ChangeTracker.Clear();
            if (!await db.WaitlistEntries.AnyAsync(w => w.AppointmentId == appointmentId && w.CustomerAccountId == CustomerAccountId))
                throw;
        }

        return Ok(new { ok = true });
    }

    // Without the service's duration (a page from before itemId was sent): the slot must start
    // inside the appointment.
    private static bool SlotStillCovered(string startTime, int? duration, Appointment appointment)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(startTime, @"\A[0-9]{2}:[0-9]{2}\z")) return false;
        var end = duration is > 0 ? AvailabilityService.AddMinutes(startTime, duration.Value) : null;
        return end is not null
            ? AvailabilityService.Overlaps(startTime, end, appointment.StartTime, appointment.EndTime)
            : string.CompareOrdinal(startTime, appointment.StartTime) >= 0 && string.CompareOrdinal(startTime, appointment.EndTime) < 0;
    }
}
