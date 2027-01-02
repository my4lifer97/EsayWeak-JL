using System.Security.Claims;
using BarberSaas.Api.Data;
using BarberSaas.Api.DTOs;
using BarberSaas.Api.Filters;
using BarberSaas.Api.Models;
using BarberSaas.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BarberSaas.Api.Controllers;

[ApiController]
[Route("api/{slug}")]
public class BookingController(
    AppDbContext db, AvailabilityService availability, FollowService followService, IWebHostEnvironment env,
    WaitlistService waitlist, AppointmentCancellationService cancellationService,
    NotificationOutbox notifications, PushService push, AppChatNotices chat, BookingRules bookingRules) : ControllerBase
{
    [HttpGet("info")]
    public async Task<IActionResult> GetBusinessInfo(string slug)
    {
        var business = await db.Businesses
            .Include(b => b.Items.Where(s => s.IsActive)).ThenInclude(s => s.GalleryPhotos)
            .Include(b => b.WorkingHours.Where(w => w.IsActive))
            .FirstOrDefaultAsync(b => b.Slug == slug);

        // A sign-up whose email was never confirmed has no storefront yet (QA run 7).
        if (business is null || !business.EmailVerified) return NotFound(new { error = "Not found" });

        var isRTL = business.Language is Language.AR or Language.HE;
        var activeDays = business.WorkingHours.Select(w => w.DayOfWeek).ToArray();

        // By the name in the business's own language (QA run 9: a Hebrew shop's list was sorted by
        // its English names, so it looked unsorted).
        var items = business.Items.OrderBy(s => business.Language switch
            {
                Language.HE => s.NameHe,
                Language.AR => s.NameAr,
                _ => s.NameEn,
            }, StringComparer.CurrentCultureIgnoreCase).Select(s => new ItemDto(
            s.Id, s.BusinessId, s.NameEn, s.NameAr, s.NameHe, s.DurationMinutes, s.Price, s.IsActive,
            s.PhotoMode.ToString(), s.IsBookable, s.GalleryPhotos.Select(p => new ItemGalleryPhotoDto(p.Id, p.Url)).ToList(), s.Photo)).ToList();

        bool isFollowed = false, blocked = false;
        if (User.FindFirst("type")?.Value == "customer")
        {
            var accountId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            blocked = await db.IsBlockedAsync(business.Id, accountId);
            isFollowed = await db.Follows.AnyAsync(f => f.CustomerAccountId == accountId && f.BusinessId == business.Id);
        }

        // Resolved by slug regardless of IsListed -- unlisting hides a business from the directory
        // only; a direct or shared storefront link keeps working.
        return Ok(new PublicBusinessDto(
            business.Slug, business.Name, business.Description, business.Logo,
            business.Language.ToString(), isRTL, activeDays, items, isFollowed, business.WaitlistEnabled,
            business.City, business.AddressLine, business.MapUrl,
            business.RatingCount, business.RatingAverage,
            await availability.GetOpenDates(business.Id, 60),
            await availability.GetUpcomingHours(business.Id, 7),
            bookingRules.AcceptsBookings(business) && !blocked,
            await db.BusinessTypeDefinitions.Where(t => t.Id == business.BusinessTypeId).Select(t => t.Key).FirstOrDefaultAsync(),
            await db.Follows.CountAsync(f => f.BusinessId == business.Id),
            business.Instagram, blocked ? null : business.PublicWhatsApp, business.Latitude, business.Longitude,
            blocked ? 0 : await db.BusinessPosts.CountAsync(p => p.BusinessId == business.Id),
            business.ChatbotInquiryEnabled && !blocked, business.CoverPhoto, business.CancelHoursBefore));
    }

    [HttpGet("availability")]
    public async Task<IActionResult> GetAvailability(string slug, [FromQuery] string date, [FromQuery] string itemId,
        [FromQuery] string? excludeAppointmentId = null, [FromQuery] string? token = null)
    {
        var business = await db.Businesses.FirstOrDefaultAsync(b => b.Slug == slug && b.EmailVerified);
        if (business is null) return NotFound(new { error = "Not found" });

        var item = await db.Items.FirstOrDefaultAsync(s => s.Id == itemId && s.BusinessId == business.Id && s.IsActive);
        if (item is null) return NotFound(new { error = "Item not found" });
        if (!item.IsBookable || item.DurationMinutes is null) return BadRequest(new { error = "This item is not bookable" });

        // Rescheduling: the appointment being moved doesn't block its own neighbouring slots. Only
        // honored with its cancel token, so nobody can hide someone else's booking from the list.
        string? exclude = null;
        if (!string.IsNullOrEmpty(excludeAppointmentId) && !string.IsNullOrEmpty(token)
            && await db.Appointments.AnyAsync(a => a.Id == excludeAppointmentId && a.BusinessId == business.Id && a.CancelToken == token))
            exclude = excludeAppointmentId;

        var slots = await availability.GetAvailableSlots(business.Id, date, item.DurationMinutes.Value, exclude);
        // Only worth the extra query when there's actually nothing to offer -- lets the customer
        // see WHY (closed by the owner, with an optional reason) instead of a bare "no times".
        var blockInfo = slots.Count == 0 ? await availability.GetFullDayBlockInfo(business.Id, date) : null;
        return Ok(new { slots, isBlocked = blockInfo is not null, blockedReason = blockInfo?.Reason });
    }

    // Same as availability above, but includes booked slots (flagged, not hidden) so the
    // waitlist feature can let a customer see and join the waitlist for an already-booked slot
    // instead of it just disappearing from the schedule.
    [HttpGet("availability/full")]
    public async Task<IActionResult> GetFullAvailability(string slug, [FromQuery] string date, [FromQuery] string itemId)
    {
        var business = await db.Businesses.FirstOrDefaultAsync(b => b.Slug == slug && b.EmailVerified);
        if (business is null) return NotFound(new { error = "Not found" });

        var item = await db.Items.FirstOrDefaultAsync(s => s.Id == itemId && s.BusinessId == business.Id && s.IsActive);
        if (item is null) return NotFound(new { error = "Item not found" });
        if (!item.IsBookable || item.DurationMinutes is null) return BadRequest(new { error = "This item is not bookable" });

        var slots = await availability.GetSlotsWithBookingInfo(business.Id, date, item.DurationMinutes.Value);
        var blockInfo = slots.Count == 0 ? await availability.GetFullDayBlockInfo(business.Id, date) : null;
        return Ok(new { slots, isBlocked = blockInfo is not null, blockedReason = blockInfo?.Reason });
    }

    [HttpPost("appointments")]
    public async Task<IActionResult> BookAppointment(string slug, [FromBody] BookAppointmentRequest req)
    {
        // Cleaned like the owner's: a zero-width-only name or an RTL override was saved (QA run 9).
        req = req with
        {
            CustomerName = TextClean.Name(req.CustomerName ?? ""),
            CustomerFamilyName = req.CustomerFamilyName is null ? null : TextClean.Name(req.CustomerFamilyName),
        };
        if (req.CustomerName.Length == 0)
            return BadRequest(new { error = "Please enter your name." });
        var business = await db.Businesses.FirstOrDefaultAsync(b => b.Slug == slug && b.EmailVerified);
        if (business is null) return NotFound(new { error = "Not found" });

        if (!bookingRules.AcceptsBookings(business) || User.FindFirst("type")?.Value == "customer" && await db.IsBlockedAsync(business.Id, User.FindFirstValue(ClaimTypes.NameIdentifier)))
            return StatusCode(403, new { error = Blocks.NoBookings });

        var item = await db.Items.FirstOrDefaultAsync(s => s.Id == req.ItemId && s.BusinessId == business.Id && s.IsActive);
        if (item is null) return NotFound(new { error = "Item not found" });
        if (!item.IsBookable || item.DurationMinutes is null) return BadRequest(new { error = "This item is not bookable" });

        string? photoUrl = null;
        if (item.PhotoMode == ItemPhotoMode.OwnerGallery)
        {
            if (string.IsNullOrWhiteSpace(req.GalleryPhotoId))
                return BadRequest(new { error = "Please choose a photo for this service." });
            var photo = await db.ItemGalleryPhotos.FirstOrDefaultAsync(p => p.Id == req.GalleryPhotoId && p.ItemId == item.Id);
            if (photo is null) return BadRequest(new { error = "The selected photo is no longer available." });
            photoUrl = photo.Url;
        }
        else if (item.PhotoMode == ItemPhotoMode.CustomerUpload)
        {
            if (string.IsNullOrWhiteSpace(req.CustomerPhotoUrl) || !ImageUpload.IsCustomerPhotoUrl(req.CustomerPhotoUrl))
                return BadRequest(new { error = "Please upload a photo for this service." });
            photoUrl = req.CustomerPhotoUrl;
        }
        else if (item.PhotoMode == ItemPhotoMode.Both)
        {
            if (!string.IsNullOrWhiteSpace(req.GalleryPhotoId))
            {
                var photo = await db.ItemGalleryPhotos.FirstOrDefaultAsync(p => p.Id == req.GalleryPhotoId && p.ItemId == item.Id);
                if (photo is null) return BadRequest(new { error = "The selected photo is no longer available." });
                photoUrl = photo.Url;
            }
            else if (!string.IsNullOrWhiteSpace(req.CustomerPhotoUrl))
            {
                if (!ImageUpload.IsCustomerPhotoUrl(req.CustomerPhotoUrl))
                    return BadRequest(new { error = "Invalid photo reference." });
                photoUrl = req.CustomerPhotoUrl;
            }
            else
            {
                return BadRequest(new { error = "Please choose or upload a photo for this service." });
            }
        }

        // Booking needs a logged-in customer (WhatsApp link or phone OTP), and the phone always
        // comes from that verified session, never from the form -- otherwise anyone could book
        // under someone else's number, landing in their My Bookings and overwriting their name.
        // The website already only shows the booking wizard behind CustomerProtectedRoute.
        // Checked before the slot: a signed-out request for a taken time got 409, not 401 (QA run 6).
        var customerAccountId = User.FindFirst("type")?.Value == "customer" ? User.FindFirstValue(ClaimTypes.NameIdentifier) : null;
        // Normalized again because a session issued before phones were canonicalized can still
        // carry the old local format in its claim.
        var phone = PhoneNormalizer.Normalize(User.FindFirst("phone")?.Value ?? "");
        if (customerAccountId is null || string.IsNullOrEmpty(phone))
            return Unauthorized(new { error = "Please log in to book." });

        var slots = await availability.GetAvailableSlots(business.Id, req.Date, item.DurationMinutes.Value);
        if (!slots.Any(s => s.Start == req.StartTime))
            return Conflict(new { error = "Slot no longer available", slotTaken = true });

        var endTime = AvailabilityService.AddMinutes(req.StartTime, item.DurationMinutes.Value);
        var requestedDate = DateTime.Parse(req.Date + "T00:00:00Z").ToUniversalTime();

        // Booking a business once is enough to follow them — no separate follow click required.
        // Done as its own save (before any Customer/Appointment tracking below) so FollowService
        // can safely clear the change tracker if it needs to recover from a concurrent duplicate.
        await followService.EnsureFollowed(customerAccountId, business.Id);

        // Per-customer limits (matched by phone, not account, so a guest booking can't dodge
        // them by simply not logging in). Counts CONFIRMED bookings with this business only.
        var hasLimits = business.MaxBookingsPerDay is not null || business.MaxBookingsPerWeek is not null;
        // Held until the booking commits, so one customer's parallel requests count each other:
        // limit 1/day with 4 requests at once used to give 3 bookings (QA run 3). This lock is
        // always taken before TrySaveOrDetectConflict's per-date lock, never after, so no deadlock.
        await using var limitTx = hasLimits ? await db.Database.BeginTransactionAsync() : null;
        if (await availability.LockedBookingLimitError(business, phone, requestedDate) is { } limitError)
            return StatusCode(409, new { error = limitError });

        var customer = await db.Customers.FirstOrDefaultAsync(c => c.BusinessId == business.Id && c.Phone == phone);
        if (customer is null)
        {
            customer = new Customer
            {
                Name = req.CustomerName, FamilyName = req.CustomerFamilyName ?? "", Phone = phone,
                BusinessId = business.Id, CustomerAccountId = customerAccountId,
            };
            db.Customers.Add(customer);
        }
        else
        {
            // Always editable, for everyone -- the form is prefilled from whatever's already on
            // file (the customer's own account name, itself only ever auto-filled from a WhatsApp
            // profile name on that account's first-ever creation, see
            // CustomerAuthController.LoginWithWhatsApp), but the customer can still correct it, and
            // that correction is what's remembered from here on.
            customer.Name = req.CustomerName;
            customer.FamilyName = req.CustomerFamilyName ?? "";
            customer.CustomerAccountId = customerAccountId;
        }

        var appointment = new Appointment
        {
            BusinessId = business.Id,
            CustomerId = customer.Id,
            ItemId = item.Id,
            Date = requestedDate,
            StartTime = req.StartTime,
            EndTime = endTime,
            Notes = TextClean.Note(req.Notes),
            PhotoUrl = photoUrl,
            Status = AppointmentStatus.CONFIRMED,
        };
        db.Appointments.Add(appointment);

        // If this booking is the customer finishing a WhatsApp-issued link, clear the "awaiting
        // booking completion" flag that's been keeping the bot quiet for this phone (see
        // WhatsAppController.IssueBookingLink) -- committed in the same save as the appointment
        // itself below. No-op for a booking that didn't come from WhatsApp.
        var pendingWhatsAppState = await db.WhatsAppConversationStates
            .FirstOrDefaultAsync(s => s.BusinessId == business.Id && s.Phone == phone && s.AwaitingBookingCompletion);
        // The chat this booking came from, else the language the chatbot last spoke with this
        // customer in (like owner notices and waitlist messages, QA run 4), else the chatbot default.
        var confirmationLang = pendingWhatsAppState?.Language
            ?? await db.CustomerAccounts.Where(a => a.Id == customerAccountId).Select(a => a.LastMessageLanguage).FirstOrDefaultAsync()
            ?? (business.ChatbotDefaultLanguage ?? business.Language).ToString();
        if (pendingWhatsAppState is not null)
            db.WhatsAppConversationStates.Remove(pendingWhatsAppState);

        await waitlist.ResolveForRebooking(business.Id, requestedDate, req.StartTime, endTime);
        if (!await availability.TrySaveOrDetectConflict(business.Id, req.Date, req.StartTime, endTime))
            return Conflict(new { error = "Slot no longer available", slotTaken = true });
        if (limitTx is not null) await limitTx.CommitAsync();

        this.SetActivityDetail($"Booked appointment: {item.NameEn} with {business.Name} on {req.Date} at {req.StartTime}");

        chat.Add("booked", fromOwner: false, appointment, customerAccountId);
        push.ToOwner(business.Id, PushService.About("push.booked", appointment, business.Name,
            ActivityDetailExtensions.FullName(customer.Name, customer.FamilyName), item, PushService.OwnerUrl(appointment)));

        // Best-effort -- a business with a linked WhatsApp session gets every confirmed booking
        // echoed back to the customer on WhatsApp, not just ones that started there (same
        // permissive "if a number's configured" pattern as reminders/waitlist notifications).
        // Someone who uses the mobile app reads it in the chat there instead.
        if (business.WhatsAppNumber is not null && !AppChatNotices.UsesApp(
                await db.CustomerAccounts.Where(a => a.Id == customerAccountId).Select(a => a.AppSeenAt).FirstOrDefaultAsync()))
        {
            var itemDisplayName = confirmationLang switch { "AR" => item.NameAr, "HE" => item.NameHe, _ => item.NameEn };
            if (string.IsNullOrWhiteSpace(itemDisplayName)) itemDisplayName = item.NameEn;
            // ChatbotFinalMessage replaces the default text -- the last message in the customer's
            // chatbot journey, as opposed to ChatbotConfirmationMessage (sent earlier, alongside
            // the booking *link* itself, before the appointment actually exists). It takes the
            // same placeholders as the default; one with neither {date} nor {time} gets the details
            // appended, since it used to drop them entirely (QA run 2).
            var details = new Dictionary<string, string>
            {
                ["customerName"] = req.CustomerName,
                ["businessName"] = business.Name,
                ["service"] = itemDisplayName,
                ["date"] = req.Date,
                ["time"] = req.StartTime,
            };
            var finalMessage = business.ResolveChatbotFinalMessage(confirmationLang);
            string message;
            if (string.IsNullOrWhiteSpace(finalMessage))
                message = I18nService.T(confirmationLang, "whatsapp.bookingConfirmed", details);
            else
            {
                message = I18nService.Fill(finalMessage, details);
                if (!finalMessage.Contains("{date}") && !finalMessage.Contains("{time}"))
                    message += $"\n\n📅 {req.Date} · {req.StartTime} · {itemDisplayName}";
            }
            notifications.AddWhatsApp(business, phone, message, $"booking confirmation for appointment {appointment.Id}");
        }

        return StatusCode(201, new BookAppointmentResponse(appointment.Id, appointment.CancelToken));
    }

    [HttpPost("appointments/photo")]
    [RequestSizeLimit(ImageUpload.MaxRequestBytes)]
    public async Task<IActionResult> UploadAppointmentPhoto(string slug, IFormFile? file, [FromServices] RequestQuota quota, [FromServices] UploadScan scan)
    {
        // Anonymous, so limited per IP (QA run 6: unlimited 5MB uploads).
        var (allowed, retryAfter) = quota.TryTake($"photo|{HttpContext.Connection.RemoteIpAddress}", quota.PhotoUploadsPerIpPerHour, TimeSpan.FromHours(1));
        if (!allowed)
        {
            Response.Headers.RetryAfter = ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString();
            return StatusCode(429, new { error = "Too many photos were uploaded from here. Please try again later." });
        }
        var business = await db.Businesses.FirstOrDefaultAsync(b => b.Slug == slug && b.EmailVerified);
        if (business is null) return NotFound(new { error = "Not found" });

        if (await ImageUpload.ValidateAsync(file) is not { } ext)
            return BadRequest(new { error = ImageUpload.Error });
        var (clean, no) = await scan.TakeAsync($"ip {HttpContext.Connection.RemoteIpAddress}", file!);
        if (no is not null) return StatusCode(no.Status, new { error = no.Error });

        var uploadsDir = Path.Combine(env.ContentRootPath, "wwwroot", "uploads", "appointment-photos");
        Directory.CreateDirectory(uploadsDir);

        var fileName = $"{Guid.NewGuid():N}{ext}";
        await using (var stream = new FileStream(Path.Combine(uploadsDir, fileName), FileMode.Create))
            await clean.CopyToAsync(stream);

        return Ok(new { url = $"/api/uploads/appointment-photos/{fileName}" });
    }

    [HttpGet("appointments/{id}")]
    public async Task<IActionResult> GetAppointment(string slug, string id, [FromQuery] string? token)
    {
        var appointment = await db.Appointments
            .Include(a => a.Customer)
            .Include(a => a.Item)
            .Include(a => a.Business)
            .FirstOrDefaultAsync(a => a.Id == id && a.Business.Slug == slug);

        // The token is required here too, not just on cancel/reschedule: appointment ids are public
        // (GET availability/full exposes them for the waitlist), and this response carries the
        // customer's name/phone and the CancelToken itself. A wrong token gets the same 404 as a
        // missing appointment so ids can't be probed.
        if (appointment is null || string.IsNullOrEmpty(token) || appointment.CancelToken != token)
            return NotFound(new { error = "Not found" });

        return Ok(new AppointmentDetailDto(
            appointment.Id, appointment.BusinessId, appointment.CustomerId, appointment.ItemId,
            appointment.Date.ToString("yyyy-MM-dd"), appointment.StartTime, appointment.EndTime,
            appointment.Notes, AppointmentStatusHelper.CustomerFacingStatus(appointment.Status, appointment.PendingCancellationApproval, appointment.Date, appointment.EndTime), appointment.ReminderSent, appointment.CancelToken,
            appointment.CreatedAt,
            new CustomerSummary(appointment.Customer.Id, appointment.Customer.Name, appointment.Customer.FamilyName, appointment.Customer.Phone),
            new ItemSummary(appointment.Item.Id, appointment.Item.NameEn, appointment.Item.NameAr, appointment.Item.NameHe, appointment.Item.DurationMinutes, appointment.Item.Price),
            new BusinessSummary(appointment.Business.Name, appointment.Business.Slug, appointment.Business.Language.ToString()), appointment.PhotoUrl,
            appointment.RecurringSeriesId));
    }

    [HttpDelete("appointments/{id}")]
    public async Task<IActionResult> CancelAppointment(string slug, string id, [FromQuery] string token)
    {
        var appointment = await db.Appointments
            .Include(a => a.Business).Include(a => a.Item)
            .FirstOrDefaultAsync(a => a.Id == id && a.Business.Slug == slug);

        if (appointment is null) return NotFound(new { error = "Not found" });
        if (appointment.CancelToken != token) return StatusCode(403, new { error = "Invalid token" });
        // Already cancelled (or asked to be): a second click is the same answer, not an error
        // right after the first one worked (QA run 6).
        if (AlreadyCancelled(appointment)) return Ok(new { ok = true });
        if (AppointmentStatusHelper.EffectiveStatus(appointment.Status, appointment.Date, appointment.EndTime) != "CONFIRMED")
            return Conflict(new { error = "This appointment can no longer be modified" });

        if (AppointmentStatusHelper.TooLateToChange(appointment.Business.CancelHoursBefore, appointment.Date, appointment.StartTime))
            return Conflict(new { error = AppointmentStatusHelper.TooLate });
        if (!await cancellationService.CancelFromCustomerAsync(appointment))
        {
            await db.Entry(appointment).ReloadAsync();
            return AlreadyCancelled(appointment) ? Ok(new { ok = true }) : Conflict(new { error = "This appointment can no longer be modified" });
        }
        await db.SaveChangesAsync();

        // See the equivalent note in CustomerAppointmentsController.Cancel -- this doesn't always
        // finalize the cancellation; it may just freeze the slot pending owner approval instead.
        var verb = appointment.PendingCancellationApproval ? "Requested cancellation (awaiting owner approval)" : "Cancelled appointment";
        this.SetActivityDetail(
            $"{verb}: {appointment.Item.NameEn} with {appointment.Business.Name} on {appointment.Date:yyyy-MM-dd} at {appointment.StartTime}");

        return Ok(new { ok = true });
    }

    private static bool AlreadyCancelled(Appointment appointment) =>
        appointment.Status == AppointmentStatus.CANCELLED || appointment.PendingCancellationApproval;

    [HttpPatch("appointments/{id}")]
    public async Task<IActionResult> RescheduleAppointment(string slug, string id, [FromQuery] string token, [FromBody] RescheduleRequest req)
    {
        var appointment = await db.Appointments
            .Include(a => a.Item)
            .Include(a => a.Business)
            .Include(a => a.Customer)
            .FirstOrDefaultAsync(a => a.Id == id && a.Business.Slug == slug);

        if (appointment is null) return NotFound(new { error = "Not found" });
        if (appointment.CancelToken != token) return StatusCode(403, new { error = "Invalid token" });
        if (!bookingRules.AcceptsBookings(appointment.Business) || await db.IsBlockedAsync(appointment.BusinessId, appointment.Customer.CustomerAccountId)
            || await db.IsBlockedPhoneAsync(appointment.BusinessId, appointment.Customer.Phone))
            return StatusCode(403, new { error = Blocks.NoBookings });
        if (appointment.PendingCancellationApproval || AppointmentStatusHelper.EffectiveStatus(appointment.Status, appointment.Date, appointment.EndTime) != "CONFIRMED")
            return Conflict(new { error = "This appointment can no longer be modified" });
        if (!appointment.Item.IsBookable || appointment.Item.DurationMinutes is null)
            return Conflict(new { error = "This appointment can no longer be modified" });

        if (AppointmentStatusHelper.TooLateToChange(appointment.Business.CancelHoursBefore, appointment.Date, appointment.StartTime))
            return Conflict(new { error = AppointmentStatusHelper.TooLate });
        var slots = await availability.GetAvailableSlots(appointment.BusinessId, req.Date, appointment.Item.DurationMinutes.Value, appointment.Id);
        if (!slots.Any(s => s.Start == req.StartTime))
            return Conflict(new { error = "Slot not available" });

        // Moving into a day or week that's already at the customer's limit counts like booking
        // there (QA run 3: a reschedule got around "1 per day").
        var limitDate = DateTime.Parse(req.Date + "T00:00:00Z").ToUniversalTime();
        var customerPhone = await db.Customers.Where(c => c.Id == appointment.CustomerId).Select(c => c.Phone).FirstAsync();

        var oldDate = appointment.Date.ToString("yyyy-MM-dd");
        var oldStartTime = appointment.StartTime;
        // Its own current slot: nothing to move. Going on would 409 against itself (the row is
        // unchanged, so the conflict check didn't leave it out) and reset the waitlist (QA run 4).
        if (oldDate == req.Date && oldStartTime == req.StartTime)
            return Ok(new { appointment.Id, Status = appointment.Status.ToString() });

        // Held from here until the move commits: parallel reschedules of one appointment (or one
        // racing a cancel) all returned 200 and the last writer won, with notices for times that
        // never stuck (QA run 3).
        await using var moveTx = await db.Database.BeginTransactionAsync();
        if (await availability.LockedBookingLimitError(appointment.Business, customerPhone, limitDate, appointment.Id) is { } limitError)
            return StatusCode(409, new { error = limitError });
        if (!await cancellationService.TryClaimAsync(appointment, appointment.Status, appointment.PendingCancellationApproval))
            return Conflict(new { error = "This appointment can no longer be modified" });
        var freedSlot = await waitlist.DetachForReschedule(appointment);

        appointment.Date = DateTime.Parse(req.Date + "T00:00:00Z").ToUniversalTime();
        appointment.StartTime = req.StartTime;
        appointment.EndTime = AvailabilityService.AddMinutes(req.StartTime, appointment.Item.DurationMinutes.Value);
        // Both reminders are for the new time, including the 3-hours-before one.
        appointment.ReminderSent = false;
        appointment.ReminderSentSoon = false;
        await AttendanceQuestion.ForgetAsync(db, appointment);

        await waitlist.ResolveForRebooking(appointment.BusinessId, appointment.Date, appointment.StartTime, appointment.EndTime);
        if (!await availability.TrySaveOrDetectConflict(appointment.BusinessId, req.Date, req.StartTime, appointment.EndTime))
            return Conflict(new { error = "Slot not available" });
        await moveTx.CommitAsync();
        if (freedSlot is not null)
        {
            await waitlist.NotifyForCancellation(freedSlot);
            await db.SaveChangesAsync();
        }

        chat.Add("customerMoved", fromOwner: false, appointment, appointment.Customer.CustomerAccountId, AppChatNotices.About(appointment, oldDate, oldStartTime));
        push.ToOwner(appointment.BusinessId, PushService.MovedByCustomer(appointment, oldDate, oldStartTime));
        this.SetActivityDetail(
            $"Rescheduled appointment: {appointment.Item.NameEn} with {appointment.Business.Name} from {oldDate} {oldStartTime} to {req.Date} at {req.StartTime}");

        return Ok(new { appointment.Id, Status = appointment.Status.ToString() });
    }
}

// NotifyCustomer is read only by the owner's reschedule (AdminController).
public record RescheduleRequest(string Date, string StartTime, bool NotifyCustomer = true);
