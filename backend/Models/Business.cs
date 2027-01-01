using System.ComponentModel.DataAnnotations;

namespace BarberSaas.Api.Models;

public enum Language { EN, AR, HE }
public enum SubStatus { TRIAL, ACTIVE, EXPIRED }
public enum AppointmentStatus { CONFIRMED, CANCELLED, COMPLETED }
public enum ItemPhotoMode { None, OwnerGallery, CustomerUpload, Both }
public enum WaitlistEntryStatus { WAITING, NOTIFIED, RESOLVED }
// Coarse business-level classification. Appointment: scheduling only. Showcase: a
// product/service catalog with no booking. Both: mixes bookable and non-bookable items.
public enum BusinessModel { Appointment, Showcase, Both }

public class Business
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    // System-generated login identifier (firstname + first two letters of family name, deduped with
    // a numeric suffix). Set only for accounts created via
    // PlatformAdminController.ApproveBusinessOwnerRequest; null for self-service registrations,
    // which still log in by email. Unique (partial — Postgres allows multiple NULLs). See
    // UsernameGenerator and AuthController.Login (which accepts email OR username).
    public string? Username { get; set; }
    public string PasswordHash { get; set; } = "";
    public string? Phone { get; set; }
    public string Slug { get; set; } = "";
    public string? Logo { get; set; }
    // The wide photo at the top of the business's page; null shows the drawn strip.
    public string? CoverPhoto { get; set; }
    public string? Description { get; set; }
    public Language Language { get; set; } = Language.EN;
    // The phone number linked to this business's self-hosted WhatsApp chatbot session (Baileys,
    // via whatsapp-bridge) -- set automatically once the platform admin links a number by QR code
    // (see PlatformAdminController's whatsapp/link endpoints), not self-configured by the business.
    // Session credentials themselves live only in the bridge service, never here.
    public string? WhatsAppNumber { get; set; }
    public DateTime TrialEndsAt { get; set; }
    public SubStatus SubscriptionStatus { get; set; } = SubStatus.TRIAL;
    // Cardcom's reusable charge token (from LowProfile/Create with Operation=ChargeAndCreateToken).
    // Null until the business's first successful payment.
    public string? CardcomToken { get; set; }
    // Latest Cardcom LowProfileId whose result has been processed -- webhook idempotency guard,
    // since Cardcom's webhook may redeliver the same notification.
    public string? CardcomLastLowProfileId { get; set; }
    // Drives the recurring-charge cron job (GET /api/cron/charge-subscriptions): null until the
    // first successful charge, then bumped by exactly 1 month on each successful recurring charge.
    public DateTime? CardcomNextChargeAt { get; set; }
    // Last paid day (Israeli date, inclusive) for owners who pay the platform admin directly, set
    // on the platform-admin business page. Null for everyone else. When it passes the business
    // keeps working: PaidPeriodMonitor tells the admin, who renews or disables it.
    public DateOnly? PaidUntil { get; set; }
    // The PaidUntil value the admin was last alerted about, so each date alerts once and a new
    // date re-arms it.
    public DateOnly? PaidUntilAlertSentFor { get; set; }
    // When the owner agreed to the terms and privacy policy on the sign-up form, and which version
    // (LegalTerms.Version). Null for accounts from before this was stored (QA run 11).
    public DateTime? TermsAcceptedAt { get; set; }
    public string? TermsVersion { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public bool EmailVerified { get; set; } = false;

    // Null means unlimited. Enforced per-customer (matched by phone) in BookingController.
    public int? MaxBookingsPerDay { get; set; }
    public int? MaxBookingsPerWeek { get; set; }
    // How many hours before the start a customer can still cancel or move a booking. Null: until it starts.
    public int? CancelHoursBefore { get; set; }
    // Up to when the owner has seen the comments under their posts, on Notifications.
    public DateTime CommentsSeenAt { get; set; } = DateTime.UtcNow;

    public bool WaitlistEnabled { get; set; } = false;
    // When true, a customer cancelling doesn't finalize the cancellation immediately -- the slot
    // is frozen (Appointment.PendingCancellationApproval) and the owner is asked (WhatsApp and/or
    // email, below) to decide (offer to waitlist / cancel silently / replace customer) via the
    // dashboard.
    public bool RequireApprovalOnCustomerCancel { get; set; } = false;
    // How the owner is asked -- either channel or both, in the business's Language. A blank
    // number/address falls back to the business's own Phone/Email. WhatsApp is on by default
    // (the original, only behavior). If no enabled channel can actually reach the owner, the
    // cancellation just goes through immediately (AppointmentCancellationService).
    public bool CancelApprovalNotifyViaWhatsApp { get; set; } = true;
    public string? CancelApprovalWhatsAppNumber { get; set; }
    public bool CancelApprovalNotifyViaEmail { get; set; } = false;
    public string? CancelApprovalEmail { get; set; }

    // WhatsApp chatbot customization ("Simple Mode" per the product spec). When ChatbotEnabled is
    // false, WhatsAppController sends no automated reply at all -- the business wants to answer
    // messages themselves instead. Each message is free text per language (like Item.NameEn/Ar/He);
    // an empty/null value for the customer's resolved language means "use the built-in default
    // text for that language" (see I18nService) -- it never borrows another language's text.
    public bool ChatbotEnabled { get; set; } = true;
    public string? ChatbotWelcomeMessageEn { get; set; }
    public string? ChatbotWelcomeMessageAr { get; set; }
    public string? ChatbotWelcomeMessageHe { get; set; }
    public string? ChatbotConfirmationMessageEn { get; set; }
    public string? ChatbotConfirmationMessageAr { get; set; }
    public string? ChatbotConfirmationMessageHe { get; set; }
    // Replaces the default "whatsapp.bookingConfirmed" text BookingController sends once a booking
    // actually completes -- the last message in the customer's chatbot journey, as opposed to
    // ChatbotConfirmationMessage (sent earlier, alongside the booking *link*).
    public string? ChatbotFinalMessageEn { get; set; }
    public string? ChatbotFinalMessageAr { get; set; }
    public string? ChatbotFinalMessageHe { get; set; }

    // When the owner last opened the mobile app, like CustomerAccount.AppSeenAt.
    public DateTime? AppSeenAt { get; set; }

    public string? ResolveChatbotWelcomeMessage(string lang) =>
        lang switch { "AR" => ChatbotWelcomeMessageAr, "HE" => ChatbotWelcomeMessageHe, _ => ChatbotWelcomeMessageEn };
    public string? ResolveChatbotConfirmationMessage(string lang) =>
        lang switch { "AR" => ChatbotConfirmationMessageAr, "HE" => ChatbotConfirmationMessageHe, _ => ChatbotConfirmationMessageEn };
    public string? ResolveChatbotFinalMessage(string lang) =>
        lang switch { "AR" => ChatbotFinalMessageAr, "HE" => ChatbotFinalMessageHe, _ => ChatbotFinalMessageEn };

    // Whether new bookings are taken: not disabled by the platform, subscription not expired, trial
    // not over. One rule for the directory, the storefront, booking, reschedules, the waitlist and
    // the chatbot (QA run 4: a disabled business still took bookings nobody at it could see, and an
    // ended trial stayed listed and failed only at the last step). Cancelling stays possible.
    // AcceptsBookingsAt is the same rule for a query; keep the two in sync. enforceTrial is false
    // until billing is configured (Services/BookingRules, which callers go through).
    public bool AcceptsBookings(DateTime utcNow, bool enforceTrial) =>
        !IsDisabled && SubscriptionStatus != SubStatus.EXPIRED
        && !(enforceTrial && SubscriptionStatus == SubStatus.TRIAL && TrialEndsAt < utcNow);

    public static System.Linq.Expressions.Expression<Func<Business, bool>> AcceptsBookingsAt(DateTime utcNow, bool enforceTrial) =>
        b => !b.IsDisabled && b.SubscriptionStatus != SubStatus.EXPIRED
            && !(enforceTrial && b.SubscriptionStatus == SubStatus.TRIAL && b.TrialEndsAt < utcNow);

    // Overrides the fallback language WhatsAppController.ResolveLanguage uses for a signal-less
    // message (pure digits/emoji, no letters) with no open conversation to inherit from. Null
    // means "fall back to the general Language field" -- kept separate because Language also
    // drives the admin dashboard/storefront locale, which an owner may want in a different
    // language than what they expect the chatbot to default to with customers.
    public Language? ChatbotDefaultLanguage { get; set; }

    // Optional "Inquiry" section (WhatsAppController) alongside normal booking -- lets a customer
    // ask a free-form question / reach the owner directly instead of going through service
    // selection, via the literal $1 (booking) / $2 (inquiry) commands. Off by default; a business
    // that only wants bookings sees no behavior change at all.
    public bool ChatbotInquiryEnabled { get; set; } = false;
    // Where the owner wants to be pinged when a customer starts an inquiry, on top of the always-on
    // in-app inbox (see ChatbotInquiry) -- either channel, both, or neither. Each needs its own
    // contact value filled in to actually fire (WhatsAppController checks both).
    public bool InquiryNotifyViaWhatsApp { get; set; } = false;
    public string? InquiryWhatsAppNumber { get; set; }
    public bool InquiryNotifyViaEmail { get; set; } = false;
    public string? InquiryEmail { get; set; }

    // Nullable so existing/legacy rows can be backfilled to a seeded lookup row rather than
    // requiring every tenant to have one from day one.
    public string? BusinessTypeId { get; set; }
    public BusinessModel BusinessModel { get; set; } = BusinessModel.Appointment;

    public BusinessTypeDefinition? BusinessType { get; set; }

    // True for an account created by PlatformAdminController.ApproveBusinessOwnerRequest with a
    // system-generated temp password -- RequirePasswordChangeFilter blocks every BusinessOnly
    // action except AuthController.ChangePassword until this is cleared.
    public bool MustChangePassword { get; set; } = false;

    // Platform-admin "Active Directory"-style account lock -- blocks only /api/auth/login (see
    // AuthController.Login); the storefront, WhatsApp bot, and existing appointments/reminders are
    // unaffected while this is set.
    public bool IsDisabled { get; set; } = false;

    // Denormalized review aggregate, recomputed from non-hidden Reviews on every review mutation
    // (see ReviewService.RecomputeAggregate) so discovery can sort/filter by rating without a
    // per-request GROUP BY. RatingAverage is 0 when RatingCount is 0.
    public int RatingCount { get; set; }
    public double RatingAverage { get; set; }

    // Discovery / storefront location. All free text entered by the business -- no geocoding or
    // lookup table. City is the filterable field (indexed, matched case-insensitively in
    // BusinessesController.Search / /cities); AddressLine and MapUrl (a pasted maps link) are
    // display-only on the public storefront.
    public string? City { get; set; }
    public string? AddressLine { get; set; }
    public string? MapUrl { get; set; }
    // The business's own spot, for "places near you" in the app: set by the owner standing there, or
    // read from a pasted map link. Without it the middle of City is used (PlaceFinder).
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    // Buttons on the business's page in the app. Instagram is the account name alone; PublicWhatsApp
    // is a number the owner chose to show, apart from Phone and the chatbot's WhatsAppNumber.
    public string? Instagram { get; set; }
    public string? PublicWhatsApp { get; set; }
    // No comments under any of the business's posts.
    public bool CommentsOff { get; set; }
    // Whether this business appears in the public directory (/browse, BusinessesController.Search).
    // Defaults true so every existing tenant stays discoverable; a direct /{slug} link keeps
    // working regardless (BookingController resolves by slug without checking this).
    public bool IsListed { get; set; } = true;

    public ICollection<Item> Items { get; set; } = [];
    public ICollection<WorkingHours> WorkingHours { get; set; } = [];
    public ICollection<Break> Breaks { get; set; } = [];
    public ICollection<BlockedSlot> BlockedSlots { get; set; } = [];
    public ICollection<DateHours> DateHours { get; set; } = [];
    public ICollection<SchedulePreset> SchedulePresets { get; set; } = [];
    public ICollection<PresetSchedule> PresetSchedules { get; set; } = [];
    public ICollection<Appointment> Appointments { get; set; } = [];
    public ICollection<Customer> Customers { get; set; } = [];
    public ICollection<Follow> Follows { get; set; } = [];
    public ICollection<RecurringSeries> RecurringSeries { get; set; } = [];
    public ICollection<Review> Reviews { get; set; } = [];
}

// Extensible lookup of business verticals ("business", "dentist", "car_dealer", ...) -- adding a
// new vertical is a data insert here, not a deploy, unlike a hardcoded enum.
public class BusinessTypeDefinition
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Key { get; set; } = "";
    public string DisplayNameEn { get; set; } = "";
    public string DisplayNameAr { get; set; } = "";
    public string DisplayNameHe { get; set; } = "";
    public bool IsActive { get; set; } = true;

    public ICollection<Business> Businesses { get; set; } = [];
}

public class Item
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public string NameEn { get; set; } = "";
    public string NameAr { get; set; } = "";
    public string NameHe { get; set; } = "";
    // Null when IsBookable is false -- a showcase-only item has no appointment duration.
    public int? DurationMinutes { get; set; }
    // Null means no price shown (e.g. "contact for price") -- meaningful for showcase items.
    public decimal? Price { get; set; }
    public bool IsActive { get; set; } = true;
    public ItemPhotoMode PhotoMode { get; set; } = ItemPhotoMode.None;
    // The service's own picture (Expo app): an uploaded photo, one from ReadyPictures, or "art:<name>", a picture drawn in the app.
    public string? Photo { get; set; }
    // Whether this item can be booked as an appointment. A Both-model business can mix bookable
    // and non-bookable items, so this lives per-item rather than only on Business.BusinessModel.
    public bool IsBookable { get; set; } = true;

    public Business Business { get; set; } = null!;
    public ICollection<Appointment> Appointments { get; set; } = [];
    public ICollection<ItemGalleryPhoto> GalleryPhotos { get; set; } = [];
    public ICollection<RecurringSeries> RecurringSeries { get; set; } = [];
}

public class ItemGalleryPhoto
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string ItemId { get; set; } = "";
    public string Url { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Item Item { get; set; } = null!;
}

// A picture the platform admin offers to every business, to choose for a service that has none of its own.
public class ReadyPicture
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Url { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class WorkingHours
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public int DayOfWeek { get; set; }
    public string StartTime { get; set; } = "";
    public string EndTime { get; set; } = "";
    public bool IsActive { get; set; } = true;

    public Business Business { get; set; } = null!;
}

public class Break
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public int DayOfWeek { get; set; }
    public string StartTime { get; set; } = "";
    public string EndTime { get; set; } = "";

    public Business Business { get; set; } = null!;
}

// A named snapshot of the 7-day WorkingHours template (e.g. "Christmas Hours"), saved so it can be
// re-applied later without re-entering every day's hours by hand. Applying overwrites the standing
// weekly template and doesn't auto-revert; the owner switches back (or applies a different preset)
// manually.
//
// Every business always has exactly one preset with IsDefault true (auto-created lazily by
// SchedulePresetService.GetOrCreateDefaultPreset if missing) -- this is the baseline schedule the
// owner always falls back to. It can be edited but never deleted or scheduled for a date range
// (see AdminController's schedule-preset endpoints), and it's the implicit RevertToPreset for
// every date-range schedule.
public class SchedulePreset
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public string Name { get; set; } = "";
    public bool IsDefault { get; set; } = false;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Business Business { get; set; } = null!;
    public ICollection<SchedulePresetDay> Days { get; set; } = [];
    public ICollection<SchedulePresetBreak> Breaks { get; set; } = [];
}

public class SchedulePresetDay
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string SchedulePresetId { get; set; } = "";
    public int DayOfWeek { get; set; }
    public string StartTime { get; set; } = "";
    public string EndTime { get; set; } = "";
    public bool IsActive { get; set; } = true;

    public SchedulePreset SchedulePreset { get; set; } = null!;
}

// A preset's own copy of recurring breaks (e.g. lunch break), separate from the live `Break` table
// the same way SchedulePresetDay is separate from WorkingHours -- applying a preset replaces the
// live Breaks with these (SchedulePresetService.ReplaceBreaks), so each preset carries its own
// break schedule rather than sharing one global list. Unlike SchedulePresetDay there's no fixed
// 7-row shape -- zero or many breaks per day, same as the live Break table.
public class SchedulePresetBreak
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string SchedulePresetId { get; set; } = "";
    public int DayOfWeek { get; set; }
    public string StartTime { get; set; } = "";
    public string EndTime { get; set; } = "";

    public SchedulePreset SchedulePreset { get; set; } = null!;
}

// A preset scheduled to take over the weekly WorkingHours template for a date range, then
// automatically revert -- e.g. "Christmas Hours" from Dec 24 to Jan 2. RevertToPresetId always
// points at the business's Default preset (SchedulePresetService.GetOrCreateDefaultPreset), so
// reverting always lands back on the baseline schedule, not a one-off snapshot. Only one row per
// business may be un-reverted at a time (enforced in the service) -- overlapping scheduled changes
// aren't supported.
public class PresetSchedule
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public string PresetId { get; set; } = "";
    public string RevertToPresetId { get; set; } = "";
    public DateTime StartDate { get; set; }
    public DateTime EndDate { get; set; }
    // Set true once SchedulePresetService has copied Preset's days onto WorkingHours (either
    // immediately, if StartDate isn't in the future, or by the daily cron once it arrives).
    public bool Applied { get; set; } = false;
    // Set true once RevertToPreset's days have been copied back -- the row is then deleted rather
    // than kept around, so this flag only matters transiently.
    public bool Reverted { get; set; } = false;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Business Business { get; set; } = null!;
    public SchedulePreset Preset { get; set; } = null!;
    public SchedulePreset RevertToPreset { get; set; } = null!;
}

public class BlockedSlot
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public DateTime Date { get; set; }
    public string? StartTime { get; set; }
    public string? EndTime { get; set; }
    public string? Reason { get; set; }

    public Business Business { get; set; } = null!;
}

// Opening hours of one date, in place of that weekday's usual ones (AvailabilityService.GetEffectiveDay).
// A date the business is closed on is a full-day BlockedSlot instead.
public class DateHours
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public DateTime Date { get; set; }
    public string StartTime { get; set; } = "";
    public string EndTime { get; set; } = "";
    // That date's breaks, "12:00-13:00,16:00-16:15"; empty for none.
    public string Breaks { get; set; } = "";

    public Business Business { get; set; } = null!;
}

public class Customer
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Name { get; set; } = "";
    public string FamilyName { get; set; } = "";
    public string Phone { get; set; } = "";
    public string BusinessId { get; set; } = "";
    public string? CustomerAccountId { get; set; }
    // What the owner wrote down about them, for the owner only: never in an answer to a customer.
    public string? OwnerNotes { get; set; }

    public Business Business { get; set; } = null!;
    public CustomerAccount? CustomerAccount { get; set; }
    public ICollection<Appointment> Appointments { get; set; } = [];
    public ICollection<RecurringSeries> RecurringSeries { get; set; } = [];
}

public class Appointment
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public string CustomerId { get; set; } = "";
    public string ItemId { get; set; } = "";
    public DateTime Date { get; set; }
    public string StartTime { get; set; } = "";
    public string EndTime { get; set; } = "";
    public string? Notes { get; set; }
    public string? PhotoUrl { get; set; }
    public AppointmentStatus Status { get; set; } = AppointmentStatus.CONFIRMED;
    public bool ReminderSent { get; set; } = false;
    public bool ReminderSentSoon { get; set; } = false;
    // The day-before reminder's "will you come? 1/2" (CronController, answered in WhatsAppController):
    // null = not asked, "ASKED" = waiting for the answer, "CONFIRMED" = the customer said yes.
    // A "no" cancels the appointment instead. Cleared when the appointment moves, like ReminderSent.
    public string? AttendanceStatus { get; set; }
    public string CancelToken { get; set; } = Guid.NewGuid().ToString("N");
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string? RecurringSeriesId { get; set; }
    // Set when a customer cancels and the business has RequireApprovalOnCustomerCancel on -- Status
    // deliberately stays CONFIRMED (so the slot keeps blocking availability/booking exactly as
    // before, no changes needed there) until the owner picks what happens to it.
    public bool PendingCancellationApproval { get; set; } = false;

    // The CANCELLED copy WaitlistService.DetachForReschedule leaves at a rescheduled appointment's
    // old time, only so the waiting entries have a freed slot to point at. Not a real booking:
    // kept out of the customer's and the owner's appointment lists (QA run 2: it showed up there
    // as a phantom "Cancelled" appointment next to the moved one).
    public bool IsWaitlistCarrier { get; set; } = false;

    // The owner marked that the customer didn't come. Only on a visit that is over; not shown to the customer.
    public bool NoShow { get; set; } = false;

    public Business Business { get; set; } = null!;
    public Customer Customer { get; set; } = null!;
    public Item Item { get; set; } = null!;
    public RecurringSeries? RecurringSeries { get; set; }
    public ICollection<WaitlistEntry> WaitlistEntries { get; set; } = [];
}

public class RecurringSeries
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string BusinessId { get; set; } = "";
    public string CustomerId { get; set; } = "";
    public string ItemId { get; set; } = "";
    public int DayOfWeek { get; set; }
    public string StartTime { get; set; } = "";
    public string? Notes { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime StartDate { get; set; }
    public DateTime? EndDate { get; set; }
    // Rolling cursor: last calendar date the generator has evaluated (created OR skipped) for this rule.
    public DateTime? LastGeneratedThrough { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    // Same semantics as CreateAdminAppointmentRequest.Force for a one-off appointment, but
    // persisted -- RecurringAppointmentService.GenerateForSeries re-checks availability for every
    // future occurrence, forever, not just at creation, so the bypass has to live on the series
    // itself rather than being a one-time flag on the creation request.
    public bool Force { get; set; } = false;

    public Business Business { get; set; } = null!;
    public Customer Customer { get; set; } = null!;
    public Item Item { get; set; } = null!;
    public ICollection<Appointment> Appointments { get; set; } = [];
    public ICollection<RecurringSkip> Skips { get; set; } = [];
}

public class RecurringSkip
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string RecurringSeriesId { get; set; } = "";
    public DateTime Date { get; set; }
    public string Reason { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public RecurringSeries RecurringSeries { get; set; } = null!;
}

public class WaitlistEntry
{
    [Key] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string AppointmentId { get; set; } = "";
    public string BusinessId { get; set; } = "";
    public string CustomerAccountId { get; set; } = "";
    public WaitlistEntryStatus Status { get; set; } = WaitlistEntryStatus.WAITING;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? NotifiedAt { get; set; }

    public Appointment Appointment { get; set; } = null!;
    public Business Business { get; set; } = null!;
    public CustomerAccount CustomerAccount { get; set; } = null!;
}
