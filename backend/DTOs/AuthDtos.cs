namespace BarberSaas.Api.DTOs;

public record RegisterRequest(string Name, string Email, string Password, string Slug, string? BusinessTypeId = null, bool AcceptedTerms = false);
public record LoginRequest(string Email, string Password);
public record LoginResponse(string Token, string Id, string Name, string Email, string Slug, bool MustChangePassword = false);
public record ChangePasswordRequest(string CurrentPassword, string NewPassword);
public record VerifyEmailRequest(string Email, string Code);
public record ResendVerificationRequest(string Email);
public record ForgotPasswordRequest(string Email);
public record ResetPasswordRequest(string Email, string Code, string NewPassword);

public record ItemGalleryPhotoDto(string Id, string Url);
public record ItemDto(string Id, string BusinessId, string NameEn, string NameAr, string NameHe, int? DurationMinutes, decimal? Price, bool IsActive, string PhotoMode, bool IsBookable, List<ItemGalleryPhotoDto> GalleryPhotos, string? Photo = null);
public record SetItemPhotoRequest(string? Picture);
public record CreateItemRequest(string NameEn, string NameAr, string NameHe, int? DurationMinutes, decimal? Price, string PhotoMode = "None", bool IsBookable = true);

public record WorkingHoursDto(string? Id, int DayOfWeek, string StartTime, string EndTime, bool IsActive);
public record BreakDto(string Id, int DayOfWeek, string StartTime, string EndTime);
public record CreateBreakRequest(int DayOfWeek, string StartTime, string EndTime);
public record BlockedSlotDto(string Id, string Date, string? StartTime, string? EndTime, string? Reason);
public record CreateBlockedSlotRequest(string Date, string? StartTime, string? EndTime, string? Reason);
public record CreateBlockedRangeRequest(string StartDate, string EndDate, string? StartTime, string? EndTime, string? Reason);
public record SchedulePresetDayDto(int DayOfWeek, string StartTime, string EndTime, bool IsActive);
public record SchedulePresetBreakDto(int DayOfWeek, string StartTime, string EndTime);
public record SchedulePresetDto(string Id, string Name, DateTime CreatedAt, bool IsDefault, List<SchedulePresetDayDto> Days, List<SchedulePresetBreakDto> Breaks);
// Days/Breaks are caller-supplied (the preset editor modal always opens pre-filled with a copy of
// the current weekly hours/breaks, but the owner can freely redesign it before saving, including
// copying another preset's breaks in) -- NOT a server-side snapshot taken at save time.
public record SaveSchedulePresetRequest(string Name, List<SchedulePresetDayDto> Days, List<SchedulePresetBreakDto>? Breaks = null);
public record UpdateSchedulePresetRequest(string Name, List<SchedulePresetDayDto> Days, List<SchedulePresetBreakDto>? Breaks = null);
public record SchedulePresetRangeRequest(string StartDate, string EndDate);
// Schedule-change previews (AdminController.BlockedConflicts / PresetConflicts): EndDate null =
// the one StartDate for a block, or from StartDate (default today) on for a permanent preset.
public record BlockedConflictsRequest(string StartDate, string? EndDate, string? StartTime, string? EndTime);
public record PresetConflictsRequest(List<SchedulePresetDayDto> Days, List<SchedulePresetBreakDto>? Breaks, string? StartDate, string? EndDate);
public record ScheduleConflictDto(string Id, string Date, string StartTime, string EndTime, string CustomerName, string ItemName);
public record PresetScheduleDto(string Id, string PresetId, string PresetName, string StartDate, string EndDate, bool Applied);
public record PresetScheduleResponse(PresetScheduleDto? Schedule);

public record SettingsDto(
    string Id, string Name, string Email, string Slug, string? Phone,
    // WhatsAppNumber is read-only here -- assigned automatically once the platform admin links a
    // number by QR code (see UpdateSettingsRequest, which omits it).
    string? Description, string? Logo, string Language, string? WhatsAppNumber,
    DateTime TrialEndsAt, string SubscriptionStatus, DateOnly? PaidUntil,
    int? MaxBookingsPerDay, int? MaxBookingsPerWeek, bool WaitlistEnabled, bool RequireApprovalOnCustomerCancel,
    bool ChatbotEnabled,
    string? ChatbotWelcomeMessageEn, string? ChatbotWelcomeMessageAr, string? ChatbotWelcomeMessageHe,
    string? ChatbotConfirmationMessageEn, string? ChatbotConfirmationMessageAr, string? ChatbotConfirmationMessageHe,
    string? ChatbotFinalMessageEn, string? ChatbotFinalMessageAr, string? ChatbotFinalMessageHe,
    string? ChatbotDefaultLanguage,
    bool ChatbotInquiryEnabled, bool InquiryNotifyViaWhatsApp, string? InquiryWhatsAppNumber,
    bool InquiryNotifyViaEmail, string? InquiryEmail,
    string? City, string? AddressLine, string? MapUrl, bool IsListed,
    bool CancelApprovalNotifyViaWhatsApp, string? CancelApprovalWhatsAppNumber,
    bool CancelApprovalNotifyViaEmail, string? CancelApprovalEmail, string OwnerEmail,
    string? Instagram, string? PublicWhatsApp, double? Latitude, double? Longitude,
    // Comments under the posts, all of them at once.
    bool PostComments,
    // Tells the app that this server confirms alert contacts with a code (OwnerContactService).
    bool ContactCodes = true,
    // The person's own name, from the request the account was opened with; null for one opened without.
    string? OwnerFirstName = null, string? OwnerFamilyName = null, string? CoverPhoto = null,
    int? CancelHoursBefore = null,
    // The monthly payment by card; null while subscriptions aren't open (BillingTerms).
    BillingDto? Billing = null);

// NextChargeAt: when the card is charged next, or while PaymentFailed, the unpaid date. EndsAt: the
// last paid moment after the owner cancelled, or when a failing payment stops the business.
public record BillingDto(decimal MonthlyAmount, DateTime? NextChargeAt, DateTime? EndsAt, bool PaymentFailed);

public record ContactCodeRequest(string? Phone, string? Email, string? Code = null);

public record UpdateSettingsRequest(
    string? Name, string? Phone, string? Description, string? Language,
    int? MaxBookingsPerDay, int? MaxBookingsPerWeek, bool WaitlistEnabled = false,
    bool RequireApprovalOnCustomerCancel = false,
    bool ChatbotEnabled = true,
    string? ChatbotWelcomeMessageEn = null, string? ChatbotWelcomeMessageAr = null, string? ChatbotWelcomeMessageHe = null,
    string? ChatbotConfirmationMessageEn = null, string? ChatbotConfirmationMessageAr = null, string? ChatbotConfirmationMessageHe = null,
    string? ChatbotFinalMessageEn = null, string? ChatbotFinalMessageAr = null, string? ChatbotFinalMessageHe = null,
    string? ChatbotDefaultLanguage = null,
    bool ChatbotInquiryEnabled = false, bool InquiryNotifyViaWhatsApp = false, string? InquiryWhatsAppNumber = null,
    bool InquiryNotifyViaEmail = false, string? InquiryEmail = null,
    // The settings form always submits every field, so (like WaitlistEnabled) these are assigned
    // unconditionally rather than treated as "omitted when null". IsListed defaults true to match
    // Business.IsListed's default.
    string? City = null, string? AddressLine = null, string? MapUrl = null, bool IsListed = true,
    bool CancelApprovalNotifyViaWhatsApp = true, string? CancelApprovalWhatsAppNumber = null,
    bool CancelApprovalNotifyViaEmail = false, string? CancelApprovalEmail = null,
    // Sent by the app only.
    string? Instagram = null, string? PublicWhatsApp = null, double? Latitude = null, double? Longitude = null, bool PostComments = true, int? CancelHoursBefore = null);


public record BookAppointmentRequest(
    string ItemId, string Date, string StartTime,
    string CustomerName, string? CustomerPhone, string? Notes,
    string? GalleryPhotoId = null, string? CustomerPhotoUrl = null, string? CustomerFamilyName = null);

public record BookAppointmentResponse(string AppointmentId, string CancelToken);

public record CreateAdminAppointmentRequest(
    string? CustomerId, string? CustomerName, string? CustomerPhone,
    string ItemId, string Date, string StartTime, string? Notes,
    string? GalleryPhotoId = null, string? CustomerPhotoUrl = null, bool Force = false,
    string? CustomerFamilyName = null);

public record RecurringSkipDto(string Date, string Reason);
public record RecurringSeriesDto(
    string Id, CustomerSummary Customer, ItemSummary Item,
    int DayOfWeek, string StartTime, string? Notes, bool IsActive,
    string StartDate, string? EndDate, string? NextOccurrenceDate,
    List<RecurringSkipDto> RecentSkips);
public record CreateRecurringSeriesRequest(
    string? CustomerId, string? CustomerName, string? CustomerPhone,
    string ItemId, int DayOfWeek, string StartTime, string? Notes,
    string? StartDate = null, string? EndDate = null, string? CustomerFamilyName = null,
    bool Force = false, bool NotifyCustomer = true);

public record TimeSlot(string Start, string End);
public record BlockedDayInfo(string? Reason);
public record EffectiveDay(bool IsActive, string StartTime, string EndTime, List<TimeSlot> Breaks);

public record AvailabilityResponse(List<TimeSlot> Slots);

public record SlotWithBookingInfoDto(string Start, string End, bool Available, string? AppointmentId);

public record FullAvailabilityResponse(List<SlotWithBookingInfoDto> Slots);

public record ReplaceCustomerRequest(string? CustomerId, string? CustomerName, string? CustomerPhone, string? WaitlistEntryId = null, string? CustomerFamilyName = null, bool NotifyCustomer = true);

public record WaitlistEntrySummaryDto(string Id, string CustomerAccountId, string Name, string FamilyName, string Phone, string Status, DateTime CreatedAt);

public record AppointmentDetailDto(
    string Id, string BusinessId, string CustomerId, string ItemId,
    string Date, string StartTime, string EndTime, string? Notes,
    string Status, bool ReminderSent, string CancelToken, DateTime CreatedAt,
    CustomerSummary Customer, ItemSummary Item, BusinessSummary Business, string? PhotoUrl,
    string? RecurringSeriesId = null);

public record CustomerSummary(string Id, string Name, string FamilyName, string Phone);
// AccountId: null for someone without an app account, who can't write there and so can't be blocked.
public record CustomerListItemDto(string Id, string Name, string FamilyName, string Phone, int Visits, string? LastVisit, string? NextVisit, string? AccountId, bool Blocked,
    int NoShows = 0, string? OwnerNotes = null);
public record OwnerNotesRequest(string? Notes);
public record NoShowRequest(bool NoShow);
// One month of a business. Visits: booked and not cancelled, without the ones who didn't come. BusiestDay: 0 = Sunday.
public record MonthSummaryDto(string Month, int Visits, int Cancelled, int NoShows, int NewCustomers, int? BusiestDay, int PreviousVisits);
public record ItemSummary(
    string Id, string NameEn, string NameAr, string NameHe, int? DurationMinutes, decimal? Price,
    string PhotoMode = "None", List<ItemGalleryPhotoDto>? GalleryPhotos = null, bool IsBookable = true, string? Photo = null);
public record BusinessSummary(string Name, string Slug, string Language);

public record DashboardAppointmentDto(
    string Id, string Date, string StartTime, string EndTime,
    string Status, string? Notes, CustomerSummary Customer, ItemSummary Item, decimal? Price, string? PhotoUrl,
    string? RecurringSeriesId = null, bool PendingCancellationApproval = false, string? AttendanceStatus = null,
    bool NoShow = false, string? OwnerNotes = null);

public record ScheduleResponse(
    List<WorkingHoursDto> WorkingHours,
    List<BreakDto> Breaks,
    List<BlockedSlotDto> BlockedSlots,
    List<DateHoursDto> DateHours);

// One date's own opening hours.
public record DateHoursDto(string Date, string StartTime, string EndTime, List<TimeSlot> Breaks);
// Reason: why it is closed, shown to customers; only read when IsOpen is false.
public record SetDateRequest(bool IsOpen, string? StartTime = null, string? EndTime = null, List<TimeSlot>? Breaks = null, string? Reason = null);

public record PublicBusinessDto(
    string Slug, string Name, string? Description, string? Logo,
    string Language, bool IsRTL, int[] ActiveDays, List<ItemDto> Items, bool IsFollowed,
    bool WaitlistEnabled,
    string? City, string? AddressLine, string? MapUrl, int RatingCount, double RatingAverage,
    List<string> OpenDates, List<OpeningDayDto> OpeningHours, bool AcceptsBookings,
    string? BusinessTypeKey = null, int FollowerCount = 0,
    string? Instagram = null, string? PublicWhatsApp = null, double? Latitude = null, double? Longitude = null, int PostCount = 0,
    bool TakesMessages = true, string? CoverPhoto = null, int? CancelHoursBefore = null);

public record PostDto(string Id, bool IsVideo, string Url, string? CoverUrl, string? Caption, DateTime CreatedAt, bool Pinned = false,
    // CommentsOpen: for a customer, may they be read and written; for the owner, this post's own switch.
    int LikeCount = 0, bool Liked = false, int CommentCount = 0, bool CommentsOpen = true, List<string>? MoreUrls = null);
// Null leaves a value as it is; an empty caption removes it.
public record UpdatePostRequest(string? Caption, bool? Pinned, bool? CommentsOpen = null);

// Where the customer is, for BusinessesController.Near. In the body, not the address, so it stays out of logs.
public record NearRequest(double Lat, double Lng, string? BusinessTypeKey = null);
// Approximate: measured to the middle of the business's city.
public record NearBusinessDto(BusinessSearchResultDto Business, double Km, bool Approximate);

// Lat/Lng is the middle of the map and Km how far it reaches; From is where the customer is, when known.
public record MapRequest(double Lat, double Lng, double Km, double? FromLat = null, double? FromLng = null,
    string? BusinessTypeKey = null, string? Query = null, string? Lang = null, bool Mine = false, string? City = null, bool InView = false);
// Lat/Lng are missing for a business whose place is not known; it can still be found by name.
public record MapBusinessDto(BusinessSearchResultDto Business, double? Lat, double? Lng, bool Approximate, double? Km);
public record MapPlaceDto(string Name, double Lat, double Lng);
public record MapAnswerDto(List<MapBusinessDto> Items, List<MapPlaceDto> Places, MapPlaceDto? Here);

// One storefront opening-hours row; null times = closed that day.
public record OpeningDayDto(string Date, int DayOfWeek, string? StartTime, string? EndTime);

// Shared by BusinessesController.Search (the public directory) and .GetFollowed (the customer's
// followed list). BusinessTypeKey/City/rating/follower fields back the discovery result cards.
public record BusinessSearchResultDto(
    string Slug, string Name, string? Description, string? Logo, string Language, bool IsFollowed,
    string? BusinessTypeKey, string? City, double RatingAverage, int RatingCount, int FollowerCount);

public record CustomerAppointmentDto(
    string Id, string BusinessSlug, string BusinessName, string Date, string StartTime, string EndTime,
    string? Notes, string Status, string CancelToken, ItemSummary Item, string? PhotoUrl, DateTime CreatedAt, bool TakesMessages = true,
    // Can this customer move it or book there again.
    bool CanBook = true,
    // May they still cancel or move it themselves, and until how many hours before the start (null: until it starts).
    bool CanChange = true, int? CancelHoursBefore = null);

public record UpdateAppointmentPhotoRequest(string? GalleryPhotoId, string? CustomerPhotoUrl);

public record PlatformAdminBootstrapRequest(string Email, string Password, string Name);
public record PlatformAdminLoginRequest(string Email, string Password);
public record PlatformAdminLoginResponse(string Token, string Id, string Name, string Email);

public record PlatformAdminBusinessSummaryDto(string Id, string Name, string Email, string Slug, string SubscriptionStatus);
public record PaidPeriodEndedDto(string Id, string Name, string Slug, DateOnly PaidUntil);
// PaidUntil is "yyyy-MM-dd"; null clears it.
public record SetPaidUntilRequest(string? PaidUntil);
public record PlatformAdminBusinessDetailDto(
    string Id, string Name, string Email, string Slug, string? Phone, string? Username,
    DateTime TrialEndsAt, string SubscriptionStatus, DateTime CreatedAt, string? WhatsAppNumber, bool IsDisabled, DateOnly? PaidUntil);

public record WhatsAppLinkStatusDto(string State, string? Qr, string? PhoneNumber);

// NewTempPassword: a password from generate-temp-password that the body contains -- it's applied
// only once the email is actually sent, so a failed send never leaves the owner locked out.
public record EmailOwnerRequest(string Subject, string Body, string? NewTempPassword = null);

public record PlatformAdminCustomerSummaryDto(string Id, string Name, string FamilyName, string Phone);
public record PlatformAdminCustomerDetailDto(string Id, string Name, string FamilyName, string Phone, DateTime CreatedAt);

public record PlatformAdminImpersonateResponse(string Token);

public record PlatformAdminActivityLogDto(
    string Id, string Action, string Description, string Method, string Path,
    int StatusCode, string? IpAddress, string? UserAgent, DateTime CreatedAt, bool Impersonated, bool ByPlatformAdmin);

public record BusinessTypeDto(string Id, string Key, string DisplayNameEn, string DisplayNameAr, string DisplayNameHe);

public record CreateBusinessOwnerRequestRequest(
    string BusinessName, string OwnerFirstName, string OwnerFamilyName, string Email, string Phone,
    string BusinessTypeId, string? BusinessDescription, string? SystemNeeds, string? Code, bool AcceptedTerms = false);

public record SendBusinessOwnerRequestEmailCodeRequest(string Email);

public record BusinessOwnerRequestDto(
    string Id, string BusinessName, string OwnerFirstName, string OwnerFamilyName, string Email, string Phone,
    string? BusinessTypeId, string? BusinessTypeName, string? BusinessDescription, string? SystemNeeds,
    string Status, string? RejectionNote,
    DateTime CreatedAt, DateTime? ReviewedAt, string? CreatedBusinessSlug, string? CreatedUsername);

public record ApproveBusinessOwnerRequestRequest(string Slug, bool Silent = false);
public record ApproveBusinessOwnerRequestResponse(
    string BusinessId, string Slug, string Username, string TempPassword, bool EmailSent);
public record RejectBusinessOwnerRequestRequest(string? Note);

public record PlatformAdminResetPasswordRequest(bool Temporary, string? NewPassword, bool Silent = false);
public record PlatformAdminResetPasswordResponse(string? TempPassword, bool EmailSent);

// ---- Reviews & discovery ----

// Generic paged envelope. First paginated endpoint in the codebase -- kept minimal.
public record PagedResult<T>(IReadOnlyList<T> Items, int Page, int PageSize, int Total, bool HasMore);

public record BusinessRatingDto(int Count, double Average);

// What the public sees on a business page. ReviewerName is a first name + family initial.
public record PublicReviewDto(
    string Id, int Rating, string? Comment, string ReviewerName, DateTime CreatedAt,
    string? OwnerReply, DateTime? OwnerRepliedAt);

public record PublicReviewListDto(BusinessRatingDto Rating, PagedResult<PublicReviewDto> Reviews);

// The customer's own review (author view -- editable).
public record ReviewDto(
    string Id, string BusinessSlug, int Rating, string? Comment, DateTime CreatedAt, DateTime UpdatedAt,
    string? OwnerReply, DateTime? OwnerRepliedAt);

public record ReviewEligibilityDto(bool CanReview, bool AlreadyReviewed, ReviewDto? Review);

public record CreateReviewRequest(string BusinessSlug, int Rating, string? Comment);
public record UpdateReviewRequest(int Rating, string? Comment);
public record OwnerReplyRequest(string Reply);

// Owner-facing (admin) and platform-admin moderation view.
public record AdminReviewDto(
    string Id, int Rating, string? Comment, string ReviewerName, string? ItemName,
    DateTime CreatedAt, DateTime UpdatedAt, bool IsHidden, string? OwnerReply, DateTime? OwnerRepliedAt,
    string? ItemNameAr = null, string? ItemNameHe = null);
