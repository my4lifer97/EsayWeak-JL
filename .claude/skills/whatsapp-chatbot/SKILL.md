---
name: whatsapp-chatbot
description: barber-saas WhatsApp sending (the Baileys bridge, send-only since the chatbot was removed), the owner Chats page and its ready messages, and customer login by phone code. Use when touching WhatsAppController, ChatsController, whatsapp-bridge/ or customer auth.
---

<!-- Moved out of CLAUDE.md (2026-10-25) so it loads only when needed. -->

### The chatbot was removed (2027-01-02, owner's request)
The WhatsApp chatbot (rule-based and OpenAI flows, Inquiry gate, 1/2 questions, lockout, the WhatsApp
Chats page, `/:slug/w/:token`, `/admin/chatbot`) is gone: the phone app has its own chat
(`AppChatController`) and the website's `/admin/chats` now shows that chat. A linked number is
**send-only**: `bridge/inbound` and `bridge/outgoing` accept and answer nothing, `bridge/media-wanted`
is always false, `session-event` still reports a logout. The bridge itself was not changed.
What still goes out through it: sign-in codes, reminders, confirmations, waitlist offers, owner notices.
**Nothing was deleted from the database**: the tables (`ChatMessages`, `ChatAttachments`,
`ChatbotInquiries`, `WhatsAppConversationStates`, `WhatsAppBookingTokens`) and the `Chatbot*` columns
stay, unused, until the owner says otherwise. `ChatbotInquiryEnabled` is still in use: it is the
"customers can write to me" switch of the app chat. For the old design see this file before that date in git.

### WhatsApp sending: self-hosted via Baileys (whatsapp-bridge)
As of 2026-09-18, WhatsApp's transport is a **self-hosted Baileys session per business**
(`whatsapp-bridge/`, a separate Node.js service), not Twilio's official WhatsApp Business API. Each
business owner links their own regular WhatsApp number by scanning a QR code (like WhatsApp
Web/multi-device linking) — no Meta Business Manager, no Trust Hub, no registration needed. This
replaced Twilio because Twilio's WhatsApp Business API requires Meta Business verification (Trust
Hub), which was **rejected 2026-09-15** for this unregistered personal project (no business
registry entry, matching domain, or verifiable public presence) — a wall that applies once per
Twilio account, so it blocks *any* real number, and switching BSPs doesn't help since it's a Meta
requirement, not a Twilio one. **Known, accepted tradeoff**: this uses WhatsApp outside its official
Business API and violates WhatsApp's Terms of Service — a linked number can be banned by Meta's
automated detection with no appeal.

`whatsapp-bridge` is a thin transport adapter: it holds one Baileys socket per linked business and
still posts inbound messages to `POST /api/whatsapp/bridge/inbound` (auth: shared secret header
`X-Bridge-Secret`, config `WhatsAppBridge:Secret` — same pattern as `CronSecret`, checked on both
ends), which always answers `reply: null` (send nothing). Outbound
sends (reminders, waitlist notifications, cancellation-approval requests) go through
`BridgeWhatsAppSender` (`IWhatsAppSender`, registered in `Program.cs`), which calls the bridge's
`POST /send` via `IWhatsAppBridgeClient`/`WhatsAppBridgeClient`. See `whatsapp-bridge/README.md` for
the service's own env vars and Railway deployment notes.

`Business.WhatsAppNumber` (renamed from `TwilioNumber`) is the linked number's display string —
written automatically once linking succeeds (`GetWhatsAppLinkStatus` below), never self-entered by
the business owner; their own Settings page shows it read-only. The platform admin drives linking
from `PlatformAdminBusinessDetailPage` ("Link WhatsApp" button → QR code → "Connected as +...")
via three endpoints that proxy the bridge:
- `POST /api/platform-admin/businesses/{id}/whatsapp/link` — starts a session, bridge generates a QR.
- `GET /api/platform-admin/businesses/{id}/whatsapp/status` — polled by the frontend every ~2s while
  linking; on `state: "connected"`, also writes the resolved phone number into `Business.WhatsAppNumber`.
- `DELETE /api/platform-admin/businesses/{id}/whatsapp/link` — unlinks and clears `Business.WhatsAppNumber`. If the bridge is down it still clears the number (that alone stops the bot) and returns `bridgeUnreachable: true`.

**Logout alert (2026-10-21)**: when WhatsApp itself ends a linked session (`DisconnectReason.loggedOut`: device removed on the phone, or dropped by WhatsApp) the bridge deletes the saved session and calls `POST /api/whatsapp/bridge/session-event` `{ businessId, event: "loggedOut", phoneNumber }` (`X-Bridge-Secret`, up to 5 tries a minute apart). The backend writes a `WhatsAppLink.LoggedOut` activity row and emails the platform admin through `Services/PlatformAdminAlerts` (system `IEmailSender` chain / Brevo, the same recipients as the Gmail health alert), with a link to the business page to re-link. It also clears `Business.WhatsAppNumber`, so the admin page shows "Link WhatsApp" again (the feed labels the row "WhatsApp bot logged out (system)"). A repeat within 10 minutes while the number is still cleared is ignored (one at a time per business); a logout after a re-link is reported again. An admin's own Unlink sets `session.unlinking`, so it isn't reported.

`WhatsAppBridgeClient`'s linking calls (start/status/unlink) turn any connection/HTTP failure into
`WhatsAppBridgeUnavailableException` (a subclass of `HttpRequestException`), which
`GlobalExceptionHandler` answers with a 503 and a readable message. `POST /api/whatsapp/bridge/inbound`
checks `X-Bridge-Secret` in `Filters/RequireBridgeSecretAttribute` (an authorization filter, so it runs
before body validation) and strips NUL characters from the message and profile name; any Postgres
"NUL in text" error (SQLSTATE 22021) elsewhere is a 400.

**Twilio's WhatsApp Business API integration is kept in the codebase, unregistered, as a dormant
fallback** (`TwilioWhatsAppSender`, sending only) — in case a real registered business + Trust Hub approval ever
happens later. Nothing in production currently points at it (no business has a real Twilio WhatsApp
number). `Twilio:AccountSid`/`Twilio:AuthToken` config still exists for this dormant path and for
`TwilioOtpSender` (phone+OTP customer login, a separate Twilio product — Programmable SMS, unrelated
to WhatsApp).
- Reminders (day-before and ~3-hours-before, see `/api/cron/reminders` above) are sent via an
  external cron-job.org job calling the endpoint every 15 minutes.

### Owner Chats page
`/admin/chats` is the owner's side of the **app chat** (`AppChatController`, see "App chat" in CLAUDE.md):
text, photos, files, voice recording, booking link, ready messages, block, approve a request to talk.
The website sends the header `X-Client: web`, so reading chats there does not count as "uses the app"
(`AppSeenAt`), which decides who still gets WhatsApp/email. `?with=<customerAccountId>` opens one chat.
`ChatsController` now holds only the ready messages:
**⚡ Ready messages** (`components/admin/ReadyMessagesModal`) put a text into the message box (the owner
still edits and sends it): "From the system" -- `GET .../chats/system-message?phone=&kind=&date=&itemId=`,
built by `Services/ChatTemplates` from live data in the conversation's language (`template.*` in
`I18nService`): `services` (all with duration/price), `service`, `week` (next 7 days via
`AvailabilityService.GetUpcomingHours`, so presets and full-day blocks count), `day`, `freeTimes` (the
booking page's slots for a service on a date), `address` (+ map link), `page` (storefront link),
`appointments` (this phone's upcoming ones); and "My messages" -- the owner's own `QuickReply` rows
(`GET/POST .../chats/quick-replies`, `PUT/DELETE .../{id}`, up to 100, as typed).
Clicking the customer's name in a chat offers **Book an appointment** (`NewAppointmentModal` with
`initialCustomer`) or **Add to recurring appointments** (navigates to `/admin/recurring` with the
customer in router state; the form opens on it once) or **Their appointments** (`/admin/appointments` with the
search set to their phone and the date filter on All, same router-state pattern). The customer is their `Customer` row when the
chat's `customerId` is set, else a new customer from the WhatsApp name (first word / rest) and phone,
editable in `CustomerPicker`, which now starts on a value it's given.

### Phone numbers
**Phones are stored in E.164, always.** `PhoneNormalizer.Normalize` (used everywhere phones are
stored/matched) turns a number with no `+` into a local Israeli one (`050-123-4567` →
`+972501234567`) and reads a `00` prefix as `+`, so a number the owner typed locally and WhatsApp's
E.164 `From` are the same customer. It runs at every entry point (`AdminController.ResolveCustomer`, recurring create, OTP request/verify,
booking session claim); `PhoneNormalizer.IsValid` (7–15 digits, no letters) rejects garbage on the
OTP request and owner booking/recurring forms. Rows stored before this (2026-10-11) were rewritten by
the data-only `NormalizeStoredPhones` migration, which skips (never merges) a row whose canonical form
would collide on a unique phone index — keep its SQL `tmp_canon_phone` in sync with `Normalize`.

### Customer login via phone+OTP
The way a customer signs in (`CustomerAuthController`, re-added
2026-09-14 — it existed before the WhatsApp flow replaced it as the *only* path on 2026-09-04, then
came back as an *additional* one). It exists mainly because a future native mobile app (see the
product spec's "Future Expansion: Mobile application") can't rely on "the customer already
messaged us on WhatsApp" as its only sign-in — a mobile client needs a normal, direct login it can
drive itself. The API is plain JSON-in/JWT-out already (no cookies, no web-only assumptions), so
it needs no backend changes to be consumed by a mobile client later.

Flow: `POST /api/customer/auth/otp` `{ phone, businessSlug? }` generates a 6-digit code (bcrypt-hashed in
`CustomerOtp`, 10-minute expiry, 45s cooldown + 5/hour cap — same limits as `AuthController`'s
business-side email codes). **Where it goes (2026-11-17), first that works:** (1) the WhatsApp
bot of the business named by `businessSlug` (not disabled); (2) the **platform WhatsApp number**,
bridge session `PlatformWhatsApp.SessionId` = `"platform"`, linked from the platform-admin dashboard
(`PlatformWhatsAppCard`, `GET/POST/DELETE /api/platform-admin/platform-whatsapp/...`, nothing stored
in the DB); (3) SMS via `IOtpSender`/`TwilioOtpSender`, only when `Twilio:FromNumber` is set (prod
never had one). Message `whatsapp.loginCode` in the request's `X-Lang`, else the business's
`Language`, else HE; the sender name is the business's, or `Brand.Name` for the platform number.
All failed outside Development → the code is dropped and 503, so the retry isn't held by the
cooldown. In Development failures are ignored and the code comes back as `devOtp`. The response
carries `channel` and `businessName` (shown as "We sent the code on WhatsApp from ..."). The
frontend takes the slug from `?business=` or the first segment of an explicit `?next=`
(`/{slug}/book`); browse cards pass `?business=`. Inbound/outgoing bridge events for the
`platform` session are ignored (`BridgeInbound` answers with no reply). A fixed reviewer phone/code
pair (`CustomerAuth:ReviewerPhone` / `CustomerAuth:ReviewerCode`) always succeeds without sending a
real SMS, for app-store reviewer logins once the mobile app exists. **Off unless both are set**
(2026-10-18; it used to be a hard-coded `0501234567` / `123456`, live in production). The code is
claimed with one conditional `ExecuteUpdateAsync`, so the same code sent twice at once signs in once. `POST /api/customer/auth/verify` `{ phone, otp, name?,
familyName? }` checks the code (attempts/expiry enforced), upserts `CustomerAccount` (name/
familyName required only for a brand-new account), backfills any pre-existing guest-booked
`Customer.CustomerAccountId` row for that phone (same `ExecuteUpdateAsync` pattern the WhatsApp
login uses), and returns the same JWT shape as WhatsApp login.

Frontend: `pages/public/CustomerLoginPage.tsx` (`/login`, phone → OTP two-step form, `?next=`
target, dev-code banner) and `lib/customerAuth.tsx`'s `requestOtp`/`verifyOtp` (both end at the shared `storeSession` helper). Linked from
`CustomerProtectedRoute`'s unauthenticated fallback and `CustomerAccountNav`'s logged-out state.
