using BarberSaas.Api.Models;

namespace BarberSaas.Api.Services;

// The business no longer manually marks an appointment "Completed" — once its end time has
// passed, the system treats a still-CONFIRMED appointment as completed automatically.
// CANCELLED (and any legacy manually-set COMPLETED) rows are returned as-is.
public static class AppointmentStatusHelper
{
    public static string EffectiveStatus(AppointmentStatus status, DateTime date, string endTime)
    {
        if (status != AppointmentStatus.CONFIRMED) return status.ToString();

        // EndTime ("17:30") is the business's local wall-clock hour, never converted to/from
        // UTC anywhere in this app (see AvailabilityService) — compare against local server
        // time, not DateTime.UtcNow, or this is off by the UTC offset.
        var parts = endTime.Split(':');
        var endsAt = date.Date.AddHours(int.Parse(parts[0])).AddMinutes(int.Parse(parts[1]));
        return endsAt < AppClock.Now ? "COMPLETED" : status.ToString();
    }

    // Past the last moment a customer may cancel or move it (Business.CancelHoursBefore). The owner always may.
    public const string TooLate = "It's too late to cancel or move this appointment here. Please contact the business.";
    public static bool TooLateToChange(int? hoursBefore, DateTime date, string startTime) =>
        hoursBefore is { } hours && date.Date.Add(TimeSpan.Parse(startTime)).AddHours(-hours) < AppClock.Now;

    // What the CUSTOMER sees. A PendingCancellationApproval appointment is still stored as
    // CONFIRMED (so it keeps blocking the slot exactly like a normal booking -- see
    // AppointmentCancellationService.CancelFromCustomerAsync), but the customer already asked to
    // cancel it, so it reads as CANCELLATION_PENDING: not confirmed, and not cancelled yet either,
    // since the owner may still keep it (QA run 2 found "Cancelled" misleading). Admin-facing
    // views use EffectiveStatus directly instead, since the owner needs to see it's still
    // CONFIRMED alongside the separate PendingCancellationApproval flag driving the dashboard's
    // special color.
    public static string CustomerFacingStatus(AppointmentStatus status, bool pendingCancellationApproval, DateTime date, string endTime)
    {
        var effective = EffectiveStatus(status, date, endTime);
        // A request nobody decided doesn't stay "pending" after the visit is over: the owner's
        // list already reads COMPLETED there (QA run 11).
        if (pendingCancellationApproval && effective != "COMPLETED") return "CANCELLATION_PENDING";
        return effective;
    }
}
