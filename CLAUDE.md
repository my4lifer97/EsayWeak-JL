# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Stack

**Backend**: `backend/` — ASP.NET Core 9 Web API (C#) + Entity Framework Core 9 + PostgreSQL  
**Frontend**: `frontend/` — Vite 5 + React 19 + TypeScript SPA

Despite the repo/namespace still being called `BarberSaas`, the product has been generalized to a
multi-vertical platform — see [Multi-vertical: business types & models](#multi-vertical-business-types--models).
"Barber" now survives only as one `BusinessTypeDefinition` row and in a few historical
identifiers (`BarberSaas.Api.csproj`, old migration filenames); the domain model itself is
`Business`/`Item`, not `Barber`/`Service`.

## CI

`.github/workflows/ci.yml` runs on every push to `master` and every PR: `dotnet build`/`test`
for the backend (SQLite in-memory, no Postgres service needed — see backend test docs below)
and `tsc`/`vitest`/`vite build` for the frontend, on GitHub-hosted runners (Node 22, .NET 9).
CI-only for now — no deploy step; deploys to Railway are triggered separately by pushing to
`master` (see [Deployment (Railway)](#deployment-railway)). Playwright E2E is intentionally not
in CI: it needs a live backend against a real Postgres instance plus the Vite dev server, which
is meaningfully more orchestration than the build/test jobs above.

## Node.js Environment

Two Node.js installs are on this machine:

- **Cursor Node v24** (has `node.exe`, no npm) — path:  
  `C:\Users\Jamel\AppData\Roaming\Cursor\User\globalStorage\anysphere.cursor-agent-worker\agent-cli\.local\share\cursor-agent\versions\2026.06.24-00-45-58-9f61de7`
- **VS Node v20.13.1** (has `npm.cmd` / `npx.cmd`) — path:  
  `C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Microsoft\VisualStudio\NodeJs`

Use VS npm for `npm install` and `npx.cmd vite`. Vite 5 + Tailwind 3 are pinned because VS Node v20.13.1 is below the v20.19 minimum required by Vite 9.

```powershell
$vsNpmDir = "C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Microsoft\VisualStudio\NodeJs"
$env:PATH = "$vsNpmDir;$env:PATH"
```

## Commands

### Backend (C#)
```powershell
Set-Location "C:\Users\Jamel\Desktop\EsayWeek_JL\barber-saas\backend"
dotnet run                           # Start API at http://localhost:5280
dotnet build                         # Build only
dotnet ef migrations add <Name>      # Create EF migration
dotnet ef database update            # Apply migrations
```

### Backend tests (`BarberSaas.Api.Tests/`)
```powershell
Set-Location "C:\Users\Jamel\Desktop\EsayWeek_JL\barber-saas\BarberSaas.Api.Tests"
dotnet test
```
xUnit project, sibling to `backend/` (not nested inside it — an SDK-style project's default
glob would otherwise pull the test `.cs` files into the API's own compilation). Integration
tests use `WebApplicationFactory<Program>` (`TestWebApplicationFactory.cs`) against a SQLite
in-memory database (not the EF InMemory provider — `CustomerAuthController` uses
`ExecuteUpdateAsync`, a relational-only operation InMemory can't execute); `AvailabilityServiceTests`
unit-tests `Services/AvailabilityService.cs` directly the same way. Test config (Jwt secret,
CronSecret, etc.) is injected via environment variables in the factory's constructor, not
`ConfigureAppConfiguration` — the latter applies too late for minimal-API top-level statements
that read `IConfiguration` before `WebApplicationFactory`'s hook runs, which previously caused
`JwtService` to sign tokens with a different secret than the bearer middleware validated with.

### Frontend (React)
```powershell
# Set VS npm in PATH first (see above)
Set-Location "C:\Users\Jamel\Desktop\EsayWeek_JL\barber-saas\frontend"
npx.cmd vite                         # Dev server at http://localhost:5173
npx.cmd vite build                   # Production build
npx.cmd tsc -b                       # Type check -- same as the Railway build; plain `tsc --noEmit` skips src/ (project references) and misses errors
```

Both must run simultaneously. Vite dev server proxies `/api/*` to `http://localhost:5280`.

### Frontend tests
```powershell
npx.cmd vitest run                   # Unit/component tests (jsdom + React Testing Library)
npx.cmd playwright test              # E2E — needs both dev servers already running (real API, not mocked)
```
- **Unit tests** (`*.test.ts(x)` next to the file they cover): `vitest` + `@testing-library/react`.
  `vitest` is pinned to `^3.x` — `vitest@4` requires Vite `^6/7/8`, incompatible with the
  Vite 5 pin above (Node 20.13.1); `jsdom` is pinned to `^25.x` — `jsdom@29` pulls an ESM-only
  dependency (`@exodus/bytes`) that breaks under `require()` in this toolchain.
  `ProtectedRoute`/`CustomerProtectedRoute` live in `src/components/` (not inlined in `App.tsx`)
  specifically so they're testable in isolation with a `MemoryRouter`.
- **E2E** (`e2e/*.spec.ts`): `@playwright/test`, Chromium only. Each test seeds its own business via
  direct API calls (register/login/create-item) rather than relying on existing data, so
  it's safe to run against the same DB repeatedly. `vite.config.ts`'s `test.exclude` keeps
  vitest from also picking up these `.spec.ts` files (both tools default to the same glob).
  `barber-login-gate.spec.ts` additionally needs local dev's backend `Twilio:AuthToken` user-secret
  set to `"test-auth-token"` (or export `TWILIO_AUTH_TOKEN` to match whatever it's actually set to)
  — it signs a real webhook request against that value, same as production's signature check.

## Architecture

Multi-tenant SaaS. Each **business** is a tenant identified by a URL slug (originally single-vertical
"barber shop" software; see [Multi-vertical](#multi-vertical-business-types--models) for how that
generalized). The internal C# type/table name is still `Item` for what a customer books ("Service"
in older docs/commits) — bookable and showcase-only items are the same table, distinguished by
`Item.IsBookable`.

### Feature reference (on-demand skills)
Detailed per-area notes live in `.claude/skills/*/SKILL.md` (moved out of this file 2026-10-25 so
they load only when needed). Read the matching one before changing that area:
- `.claude/skills/api-routes/SKILL.md` -- every endpoint and its rules
- `.claude/skills/bookings-and-scheduling/SKILL.md` -- availability, overlap lock, limits, waitlist, cancel approval, recurring, status, photos
- `.claude/skills/platform-admin-and-onboarding/SKILL.md` -- platform admin, owner emails, onboarding, business types, reviews, directory
- `.claude/skills/whatsapp-chatbot/SKILL.md` -- WhatsApp sending through the bridge (the chatbot was removed 2027-01-02), Chats page, customer login by phone code
- `.claude/skills/railway-and-billing/SKILL.md` -- production deploys and Cardcom

Rules that apply everywhere (details in those files):
- **"Now" is `Services/AppClock.Now`** (Israel time) -- never `DateTime.Now`/`DateTime.UtcNow` for wall-clock logic; Railway runs in UTC.
- **Production does not auto-migrate**: apply a migration to the prod DB *before* pushing the code that needs it (several outages came from the reverse).
- Backend and frontend deploy from `master` on push; `whatsapp-bridge` does not -- deploy it with `railway up --detach -s "EsayWeak-JL - WhatsApp Bridge"` from `barber-saas/` (no `--path-as-root`), after the backend it depends on is live.

### Auth
JWT Bearer token stored in `localStorage`. `api.ts` adds it automatically via request interceptor. 401 responses redirect to `/admin/login` — **except** a 401 from `/auth/login` itself (wrong password), which must NOT redirect or it wipes `LoginPage`'s own error message via a full page reload before React can render it. Admin routes are wrapped in `ProtectedRoute` (`frontend/src/components/ProtectedRoute.tsx`) which checks `useAuth().isAuthenticated`, and further gated by `/admin/set-password` while `mustChangePassword` is set (see [Business owner onboarding](#business-owner-onboarding-self-service--admin-approved)). The platform-admin panel is a fully separate auth stack (`platformAdminAuth.tsx`, `PlatformAdminProtectedRoute`) — its JWT is never sent on business/customer requests or vice versa.

**Session rules (2026-10-11):**
- `BusinessOnly` accepts only business JWTs, which are the only ones without a `type` claim. It used to only exclude customers, so a platform-admin token worked on owner routes.
- **Disabled businesses** (`Business.IsDisabled`) are blocked at login, reset-password, verify-email, *and* on every `BusinessOnly` action of an already-issued token (`Filters/BlockDisabledBusinessFilter.cs`, 403 `{ accountDisabled: true }` → `api.ts` signs out to `/admin/login?disabled=1`). Forgot-password answers them with the same silent 200 as an unknown email. Platform-admin impersonation tokens are let through so support can still look inside.
- **Who takes bookings** (`Services/BookingRules` over `Business.AcceptsBookings` / the query form `AcceptsBookingsAt`, 2026-10-21): not disabled, subscription not `EXPIRED`, and not a `TRIAL` past `TrialEndsAt` -- the trial part only once subscriptions are open (`BillingTerms`: the Cardcom keys and `Billing:StartsOn`), and never sooner than 30 days after that day: until then trials never end (owner's decision). A business failing it is left out of `/api/businesses/search` and `/cities`, `GET /api/{slug}/info` returns `acceptsBookings: false` (the storefront hides "Book" and `/:slug/book` shows `bookingUnavailable` instead of the wizard), and booking, both customer reschedules, and waitlist joins answer 403 "This business isn't taking online bookings right now". Customers can still view and cancel what they already booked.
- **A password change ends other logins** (2026-10-12). Business JWTs carry a `pwd` claim, `JwtService.PasswordStamp(PasswordHash)`, a short SHA-256 fingerprint of the bcrypt hash. The same filter returns 401 when it no longer matches, which `api.ts` turns into a sign-out. A token with no stamp (issued before this existed) is rejected too. Every path that sets a new hash ends old sessions: reset, change and the platform admin's reset-password. Change-password and reset-password return a fresh token so that device stays signed in. Impersonation tokens have no stamp and skip the check.
- **Owner emails are case-insensitive** (`Services/EmailAddress.Normalize`: trim + lowercase). New rows are stored normalized. Lookups compare `Email.ToLower()` so older mixed-case rows still match. That covers register/login/verify/forgot/reset, business-owner requests and approval. Usernames match case-insensitively at login too.
- All three auth providers call `queryClient.clear()` on login and logout, so a shared device never shows (or lets Settings save) the previous session's data. `SettingsPage` also refills its form when the business slug changes.
- `customerApi.ts`/`platformAdminApi.ts` dispatch `CUSTOMER_SESSION_EXPIRED`/`PLATFORM_ADMIN_SESSION_EXPIRED` window events on a 401 (not from their own login endpoints); the providers listen and drop to signed-out, instead of leaving "Sign Out" showing over empty pages.
- **Impersonation** ("Log in as") stores the target's token in the normal owner/customer slots plus an `impersonation` marker; `lib/impersonation.ts` owns it. Platform-admin logout or expiry calls `endImpersonation()` (removes that login, full reload), and an owner/customer logout or 401 calls `clearImpersonationMarker(type)` so the yellow banner never outlives the impersonated session.
- **One owner login per tab** (2026-10-22, QA run 4): `localStorage` is shared by every tab, so a "Log in as" or another login in a second tab used to switch an open owner tab's lists and saves to that business. `api.ts` keeps the token the tab signed in with (`setOwnerTabToken`, set by `AuthProvider` on login/logout) and sends that one; when the stored token changes in another tab (`storage` event), `AuthProvider` covers the page with `components/admin/SessionChangedNotice` (Reload), and an error from the old token doesn't sign the other tab out. The notice clears if the other tab puts the same login back.
- **Login throttling** (`Services/LoginThrottle.cs`, in memory): owner and platform-admin password logins return 429 + `Retry-After` after too many failures in 15 min: 5 per account per IP (so a stranger can't lock the real owner out), 20 per account across IPs, 50 per IP. A success clears that account+IP count, and that address skips the account-wide limit for 30 days (`LoginThrottle:TrustedIpDays`, in memory, so a restart forgets it), so a stranger with several addresses can't lock the owner or the only platform admin out. The client IP comes from `Services/ClientIp.cs` (inline middleware in `Program.cs`): the first public address in `X-Forwarded-For`, then `X-Real-IP`, skipping private/CGNAT ones. Don't use `X-Forwarded-For`'s last entry: on Railway it's `<client>, <edge>`. Reading only `X-Real-IP` (2026-10-12) broke again by 2026-10-28 (activity log showed Railway IPs). Sign-in requests log the raw headers ("Login request IP headers") to check this in `railway logs`. The headers are only read on Railway (`RAILWAY_ENVIRONMENT` set) or when `ClientIp:TrustForwardedHeaders` is true (tests set it; a local QA run that fakes client IPs needs `ClientIp__TrustForwardedHeaders=true`): anywhere else a client could write its own address and dodge every per-IP quota (QA run 11 OWN-61). Railway's edge drops a client-sent `X-Forwarded-For` (checked 2026-11-14).

**Customer routes**: `/:slug/book` and `/account/bookings` are wrapped in `CustomerProtectedRoute` (`frontend/src/components/CustomerProtectedRoute.tsx`) — an anonymous visitor to a guarded route sees an inline "Please sign in to continue" notice with a link into `/login?next=<path + query>` (the query keeps a waitlist link's slot) (phone+OTP, see [Customer login via phone+OTP](#customer-login-via-phoneotp)), not a hard redirect, since there's no single canonical sign-in page the way business/platform-admin auth has. As of the Discovery phase, **`/:slug` and `/browse` are public** (read-only storefront + directory) — moved out of the guard so a logged-out visitor who finds a business can view it; booking still needs a customer session. `/:slug/appointments/:id` (the magic-link view) is also outside the guard. `CustomerAccountNav` (shown on customer pages) links to `/login` when logged out, same as the guard's fallback.

**Following** has no dedicated page/route (`/account/following` was removed) — `BrowseBusinessesPage` (`/browse`) fetches `GET /api/businesses/followed` itself and renders a "Businesses You Follow" list below the directory results (authenticated only). A customer is auto-followed to a business the moment they book an appointment (`BookingController.BookAppointment`, which requires a customer session), not just via an explicit Follow click. The Follow button on `/:slug` and on browse cards sends an anonymous visitor to `/login?next=...`.

### i18n (Translations)
- **Frontend**: `frontend/src/lib/i18n.ts` — typed `const` object with EN/AR/HE strings (every new key must be added to all three).  
  Use `t(lang, 'key')` for UI strings and `itemName(item, lang)` for multilingual item names.  
  **Customer-facing pages** (browse/account/*, a business's public page, the booking wizard) use the
  customer's own language preference — `useCustomerAuth().language`/`setLang()`, stored under
  `localStorage['customerLang']`, defaulting to **Hebrew** when unset. This is independent of, and
  overrides, that specific business's own configured `language`/`isRTL` (their storefront
  setting) — a customer who picks English sees English everywhere, even on a Hebrew-configured
  business's page. RTL is derived from the customer's chosen language (`AR`/`HE` → `rtl`), not the
  business's `isRTL` flag. `<LanguageSwitcher />` (`frontend/src/components/customer/`) exposes the
  picker; it's on `CustomerAccountNav`, `BusinessPage`, and `BookingWizard`.
  **Admin/business dashboard pages** are unaffected — they still use `useAuth().language`, set from the
  business's own `Settings > Language` field, unrelated to any customer's choice.
  The signed-out owner pages (login, register, forgot/set password, `/request-business-account`) use the
  same `useAuth().language` (`localStorage['lang']`, default English) through `components/admin/OwnerAuthShell.tsx`,
  which adds a HE/EN/AR picker (`components/LanguagePicker.tsx`, shared with the customer `LanguageSwitcher`)
  and the `dir`; signing in replaces it with the business's setting. Placeholders like `{email}` are filled
  with `.replace()`, or `components/WithEmail.tsx` when the value needs a `<bdi>`. The platform-admin panel is English only on purpose.
- **Server error messages**: controllers write English `{ error = "..." }`. `api.ts`/`customerApi.ts` send
  `X-Lang` (owner `lang` / customer `customerLang`; `AppointmentPage` passes the business's language), and the
  global `Filters/TranslateErrorFilter.cs` swaps the text via `Services/ApiErrorTranslations.cs` for AR/HE
  (exact strings, plus regex patterns for messages with a number/name inside). A message missing there stays
  English, so add its AR/HE line when adding a user-facing error.
  Every translated page sets `dir` on its root (`AR`/`HE` → `rtl`). Inside rtl text, wrap time
  ranges, phone numbers and counts in `<bdi dir="ltr">` (or a plain `<bdi>` for a generic
  label/value row): unwrapped, "09:00 – 10:00" displays as "10:00 – 09:00" and "+972…" puts the `+`
  at the end. Phone/OTP inputs get `dir="ltr"`.
- **Backend**: `backend/Services/I18nService.cs` — static `T(lang, key, args)` for WhatsApp/reminder messages.

### Code splitting
Owner dashboard pages (inside `AdminLayout`) and all platform-admin pages are `lazyPage(() => import(...))`
in `App.tsx` (`lib/lazyPage.ts`: `React.lazy` that reloads the tab once if a chunk from an older deploy is
gone). Customer pages and the owner sign-in pages stay in the main bundle. `vite.config.ts` puts the
libraries in a separate `vendor` chunk so it stays cached across deploys. `Suspense` boundaries: the root
route's `Outlet` and `AdminLayout`'s.

### Mobile app (Capacitor, Android first)
The same React build runs as the Torlink app (`capacitor.config.ts`, appId `com.torlink.app` -- never
change it once on Google Play). Plan and phase status: `PROJECT_SUMMARY.md`.
- Everything app-only checks `isNativeApp()` (`lib/native.ts`), so the website is unchanged.
  `setUpNativeApp` (called once in `App.tsx`) adds the `native-app` class on `<html>` (safe-area padding in
  `index.css`), wires the Android back button, and catches link clicks: another site (maps, photos on the
  API host, wa.me) opens through `openExternal` (`@capacitor/browser`); a `target="_blank"` link to our own
  pages opens in place. In the app `/` redirects to `/browse`; owners use the nav's "For businesses" link.
- Build: `npm run build:app` (`vite --mode app` reads `.env.app` = the production API), then
  `cap sync android` and Gradle. The Capacitor CLI needs Node 22+: run it with Cursor's Node 24
  (`<cursor-agent>\versions\<latest>\node.exe node_modules\@capacitor\cli\bin\capacitor sync android`), and
  Gradle with a Java 21 `JAVA_HOME` (2026-12-23: `C:\Users\Jamel\.jdks\corretto-21.0.7`; the one in
  `Android Studio1\jbr` is Java 25, untested). Emulator: AVD `Pixel_7`.
- Android's status and navigation bars are always dark with light icons (`styles.xml` `systemBars`,
  `SystemBars.style` in `capacitor.config.ts`); the page sits between them.
- The app's pages run at `https://localhost`: production `AllowedOrigin` must list it, or every API call
  fails CORS. Release signing reads `android/keystore.properties` (gitignored, like `*.jks` and
  `app/google-services.json`; the repo is public).
- **Customer account deletion** (Google Play requirement): `DELETE /api/customer/account`
  (`CustomerAccountController`) removes the account, follows, reviews (ratings recomputed), waitlist entries,
  its activity rows, OTPs and booking-link tokens; the business keeps its `Customer` row (detached),
  appointments and chats. Impersonation tokens get 403. `Filters/BlockDeletedCustomerFilter` answers 401 to a
  `CustomerOnly` action whose account is gone, and `ActivityLogFilter` skips a customer token whose account
  no longer exists (its row would break the foreign key). Page: `/account/delete` (public; it is the Play
  listing's deletion URL), linked at the bottom of My bookings. Owners ask through the `DeleteAccount`
  support-ticket category.

**The app has its own screens** (`frontend/src/app/`), not the website's layout:
- `vite.config.ts`'s `app-entry` plugin swaps `src/main.tsx` for `src/app/main.tsx` in mode `app` only; the
  website build never loads `src/app/`. Preview in a browser: `npx vite --mode app` (with `VITE_API_URL=`
  empty it uses the local API through the dev proxy).
- `Start.tsx` asks customer or business owner; `customer/`, `owner/` and `shared/Chat.tsx` are the screens;
  `shell.tsx` has the bottom tabs and the sign-in guards. Addresses match the website's where both exist.
- Layout, both sides (owner, 2026-12-25): warm rounded cards on soft light, round logo, floating tab pill, coloured
  icon tiles (`Row` with `tile`). First tabs open with `Hello`. The customer's Home is Torlink's own page (Quick
  book, Businesses, next booking, my places, near you); one business shows only on its page (`customer/Storefront.tsx`). The owner's first tab shows
  their own business, quick actions, what waits for an answer, then the day. It must fit every trade: art is drawn
  from the business type (`markFor`), never one trade's pictures.
- **Business page** (owner, 2026-12-26, like a profile): `customer/Business.tsx` tabs Posts, Services, My visits, Info
  (`?tab=`; `#reviews` opens Info). WhatsApp and Instagram show only when the owner fills `Business.PublicWhatsApp` /
  `Instagram` for customers; never use their private phone or alert numbers there. Quick book: `customer/Quick.tsx`.
- **Comment alerts**: the owner's notifications list (`AppChatService.CommentNoticesAsync`) reads customers' comments straight from `PostComments`, new until
  `Business.CommentsSeenAt`; no stored notice, so a deleted comment disappears there too.
- **Posts** (`BusinessPost`, `PostsController`, limits in `PostMedia`): files in `wwwroot/uploads/posts/{businessId}`.
  The app redraws photos before sending (size, and the photo's location is dropped) and makes the video's still.
  A post has up to 20 photos and videos together, like Instagram (`MoreUrls`, the ones after `Url`, a video known by its ending; owner,
  2027-01-01, Expo app only, the older app shows the first); 60 MB a video, 200 MB a post. Migration `AddPostPhotos`, `docs/add-post-photos.sql`.
- **Feed, likes and comments** (owner, 2026-12-31, "like Instagram"; Expo app only): the customer's Home ends in an endless feed of the
  followed businesses' posts (`GET /api/customer/feed?take=&before=`; without `take`, the older app's 12 new ones), in place of near you,
  which stays on Businesses. `PostTalkController`: anyone reads comments, customers write (first name + initial shown), the owner
  answers, deletes, and blocks the writer (`AppChatBlock`, the same block as in the chat). Comments open or close for all posts
  (`Business.CommentsOff`, setting `postComments`) and for each (`BusinessPost.CommentsOff`); closed hides them from customers and keeps
  them. Migration `AddPostTalk`, `docs/add-post-talk.sql`.
  A tap on a post opens it over the whole screen (`Full` in the Expo app's `shared/Posts.tsx`; owner, 2027-01-01): buttons in a column on
  the right, comments in a low sheet with the picture small above it. The business's name on a post and on its own comments is always on the
  left, in every language; only the words go by the language they are written in (`shared/Lean.tsx`).
- **Sharing** (owner, 2027-01-01; share buttons in the Expo app only): a post is shared as `/{slug}?post={id}` and a business as
  `/{slug}`, on the website's address, through the phone's own share window (`shareLink` in the Expo app's `kit/pickers.tsx`; the
  one exception to "no phone-system windows", owner, 2027-01-01). Without the app it opens `pages/public/BusinessPage.tsx`, which shows that post
  (`components/customer/BusinessPosts.tsx`) with booking at the bottom. The link to the app there appears once `lib/appLinks.ts` has a
  store address. Opening the app itself from the link needs an installed app (Expo Go can't) and
  `/.well-known/apple-app-site-association` on the website with the Apple team ID.
- **Owner's page** (owner, 2026-12-26, "control his page like Instagram"): the Business tab (`owner/Hub.tsx`) is the public
  page with everything changed by a tap: logo, text, WhatsApp, Instagram, place, posts (`owner/Posts.tsx`: add, edit text, pin up
  to 3, delete), a guide to the next missing step, and the daily tools on its third tab. Migration `AddPostPins`,
  `docs/add-post-pins.sql`.
  A service has its own picture (owner, 2027-01-01, Expo app only): `Item.Photo` holds an uploaded photo, a picture from the
  platform admin's gallery (`ReadyPictures`, website page `/platform-admin/pictures`) or `art:<name>`, one of the drawings in
  `mobile/src/customer/pictures.ts` (on `expo-app`; never rename one). `POST`/`PUT /api/admin/items/{id}/photo`. It is apart from `PhotoMode` and
  the service's gallery photos, which customers pick from when booking. Migration `AddServicePictures`, `docs/add-service-pictures.sql`.
  The strip at the top takes the owner's own photo (`Business.CoverPhoto`, `POST`/`DELETE /api/admin/settings/cover`; owner,
  2027-01-01, Expo app only); without one it shows the trade's sign. Migration `AddCoverPhoto`, `docs/add-cover-photo.sql`.
- **Near you**: `POST /api/businesses/near` (body, so the position is not in logged addresses; never stored). A business
  without its own point (`Latitude`/`Longitude`, or a map link with coordinates) counts from its city's centre
  (`PlaceFinder`) and is marked approximate. Migration `AddBusinessPage`, `docs/add-business-page.sql`.
- **Customer lists** (owner, 2026-12-26): my places are ordered by when they were booked, newest first (`useMyPlaces`,
  `CustomerAppointmentDto.CreatedAt`). `/browse` opens on My businesses (followed); Other businesses is `?tab=other`,
  both take `near=1`, `type`, `city` (no sorting choice: the owner did not want "Top rated").
- **Search** (`/account/search`, `customer/Search.tsx`; the one field on both lists opens it): by name, city or kind.
  No map inside the app (owner, 2026-12-29): Directions opens Google Maps or Waze (`waysTo` in `customer/place.ts`).
  `POST /api/businesses/map` answers a text, a city or the followed ones (`mine`), from `PlaceFinder` only: nothing is
  looked up outside. Our server gets the customer's position rounded to ~100 m. A city matches in every spelling
  (`PlaceFinder.NamesOf`).
- **Notifications** tab (`shared/Notifications.tsx`, `side`), for both sides: the newest automatic messages.
  What happened to a booking is only here, never in the chat (owner, 2026-12-27), with its answer buttons (coming, move,
  cancel, book the freed time, decide, book again). The chat and the Chats list keep only what people wrote
  (`AppChatService.InChat`); reading one of the two leaves the other unread.
  Customer `GET /api/customer/notifications`; owner `GET /api/admin/app-notifications`, only what customers did.
  `unread-count` says how many are `notices`; they are counted on that tab, not on Chats. The customer's Profile
  opens from the picture on Home.
- **Customer Home** order: next booking, Quick book + Businesses, `GET /api/customer/feed` (new posts of followed
  businesses), my places, near you. No search box there. **Booking** opens on the first day with a free time.
- **Owner Today**: a new owner sees what is missing (services, hours) first.
- **Owner screens kept short** (owner, 2026-12-26): `owner/Hours.tsx` replaces the website's `SchedulePage` in the app: one
  line a day (edits the Default preset), days off (a holiday is one row), special hours (`PresetEditorModal` with
  `words`). `owner/Customers.tsx` (`GET /api/admin/customers`, `appointments?customerId=`) lists who booked, with visits;
  hidden on a server without the endpoint. `ServicesPage app`: a tap opens a service, one name is enough. `Shared`
  takes a `title`, and Reviews / Recurring an `empty` view, from the app. A page without photos gets `Cover`.
- An app `Sheet` is drawn at the end of `.a-app` (portal): inside a sticky bar it lies under the tabs.
- **The website's owner side matches the Expo app** (owner, 2027-01-02): every owner tool of the app is also on the
  website in the website's own look (never restyle it): `TodayPage`, `ChatsPage` (the app chat), `NotificationsPage`,
  `CustomersPage`, `MyPage` (`OwnerPosts`), `SummaryPage`, pictures per service, breaks and own hours of one date in
  `WeeklyCalendar`, "Freeze the time" in `CancelOptionsModal`. Build a new owner tool in both. `lib/readyPictures.ts` is a
  copy of the app's list. Chatbot pages were removed; `/admin/chatbot` and `/:slug/w/:token` only redirect.
- The website has the app's sky blue too (owner, 2027-01-01): tokens in `src/index.css`, still named coral and teal. Text on
  `bg-coral` is `text-on-coral`, never `text-white` (the dark theme's blue is light); calendar bookings use `bg-cal*`.
- Look: `app.css` (`.a-*` classes, colour tokens for dark and light), imported before `index.css` so
  Tailwind utilities win. Services, recurring, reviews, support, legal and the platform-admin pages
  are the website's own components inside `.a-legacy`, which only restyles them. A change to them shows in both.
- No phone-system windows (owner, 2026-12-26): `Pickers.tsx` catches taps on every `<input type="date|time">` and
  `<select>` in the app and opens the app's own sheet, shows its own message for an empty required field, and has
  the share window. Pages keep the plain HTML fields; the website is unchanged. Never add `navigator.share` or
  `alert`. Sheets close with Android's back button through the `app-back` event (`lib/native.ts`).
- Texts: `strings.ts` `tr(lang, key)` -- app-only strings as `[EN, HE, AR]`, else the website's `t()`.
- **Direct chat** (`AppChatMessage`, `AppChatService`, `AppChatController`): customer account and business
  write to each other inside the app, no WhatsApp number needed; photos and documents (documents open in the
  phone's browser through `AppChatFileLinks`, a 5-minute address); the screens poll every 4 s.
  Separate from `ChatMessage` (the removed WhatsApp chat; its rows are kept). Table: migration `AddAppChat`.
- **What a chat can send** (owner, 2026-12-31, "like WhatsApp"; Expo app only, the older app opens them as files): `AppChatMedia`
  holds the kinds, sizes (video 25 MB, the rest 16 MB) and daily limits; files are in the database for 90 days. No columns for the
  extras: a place is a message that is only a `https://maps.google.com/?q=lat,lng` address, a contact is a `.vcf` whose words are its
  name and numbers, a voice message has its seconds in its name (`voice-12.m4a`).
- **Open chat and blocking** (owner, 2026-12-31; replaces asking to talk of 2026-12-23): a customer writes whenever they like,
  no request and no approval. The owner blocks one person with a tap (`AppChatBlock`, `POST /api/admin/app-chats/{accountId}/block`
  `{ blocked }`): from the chat, the customer's page, or the followers list (`GET /api/admin/followers`, Expo app only). Since
  2027-01-01 (owner) a block closes the business to that customer everywhere, `Services/Blocks`: no booking, moving, waitlist, messages,
  comments, likes, following or notes on a booking, and it is left out of their lists and feed. They read the same words as for a business that takes no
  bookings, never that they are blocked. Earlier bookings stay and they can cancel them; reviews go on; unblocking brings all back.
  A new way for a customer to reach a business must check it (`db.IsBlockedAsync`). The page carries `talk`
  (`open` / `none`) and, for the owner, `blocked`. The Inquiry email / WhatsApp goes out for the first message after a quiet day.
  Migration `AddChatBlocks`, `docs/add-chat-blocks.sql`. Table `AppChatTalks` and the old `talk*` messages stay in the database, unused.
- **Talking on or off** (owner, 2026-12-26): `Business.ChatbotInquiryEnabled`, off until
  the owner turns it on (`owner/Settings.tsx` `ChatSettings`). Off: nobody writes in the app chat (`takesMessages`), booking messages go on.
  No suggested replies above the message box. `InquiryNotifyViaWhatsApp` and
  `CancelApprovalNotifyViaWhatsApp` reach the owner's private WhatsApp also when they use the app (`AddOwnerWhatsApp`: from
  the business's linked number, else the platform's).
- **Automatic messages** (`AppChatNotices`): every booking, move, cancellation, cancel request and answer,
  reminder and freed waitlist time is one `AppChatMessage` with a `Kind`. Both sides read the same row, each in
  its own words (`AppChatNotices.Texts`, `push.*` / `chat.*` in `I18nService`) and language (`X-Lang`); the
  server says which buttons still apply (`actions`) and only the newest message of a booking has them.
  A new kind of customer/owner message goes there too, not only to WhatsApp.
- **App or WhatsApp**: someone who loaded their chats in the last 30 days (`CustomerAccount.AppSeenAt`,
  `Business.AppSeenAt`) is told in the app and gets no WhatsApp; everyone else still does when a number is
  linked. Columns: migration `AddChatNotices`, `docs/add-chat-notices.sql`.
- **Phone notifications**: `PushService` decides what to tell whom (bookings, moves, cancellations, reminders,
  freed waitlist times, chat messages), `PushDelivery` sends after the request through `FcmPushSender`. Phones
  are in `PushDevice` (migration `AddPushDevices`, `docs/add-push-devices.sql`), registered by
  `src/app/push.ts` through `PushDevicesController`. Off until both exist: the backend setting
  `Firebase:ServiceAccount` (the service account's whole JSON key, a secret) and, when the app is built,
  `frontend/android/app/google-services.json` (gitignored). Without that file the app shows nothing about
  notifications, because the plugin crashes Android on register.
  The Expo app (`mobile/` on `expo-app`) registers an Expo address (`ExponentPushToken[...]`, `mobile/src/lib/push.ts`) in
  the same table; `PushRouter` sends those through Expo's push service (`ExpoPushSender`, no key) and the rest through Firebase.
  While it is open that app also looks every 15 s and shows what is new itself, in case the service doesn't reach Expo Go.
- **Sign-in codes by SMS**: `SendySmsSender` (`Sendy:ApiKey`, `Sendy:From`) or `TwilioOtpSender`; used when no
  WhatsApp number could send. Without either, codes can't be delivered.
- **Alert contacts are confirmed with a code** (`OwnerContactService`, `POST /api/admin/contact-codes` and `/verify`,
  `components/admin/ContactCode.tsx` on the website and in the app): `PATCH /admin/settings` refuses a new Inquiry or
  CancelApproval phone/email without one. The proof is a consumed `BusinessEmailOtp` row under a `contact:` key, so no
  table was added. Contacts saved earlier and the account's email need none. Changing the business phone doesn't move
  alerts that fell back to it: they stay on the old number, or go to email when there was none.

### Back navigation (customer pages)
`frontend/src/components/BackButton.tsx` — browser-history back (`navigate(-1)`), not a fixed
route, so it works regardless of how the customer arrived. Used on every customer-facing page
(BusinessPage, BookPage/BookingWizard step 1, MyBookingsPage, BrowseBusinessesPage,
AppointmentPage). BookingWizard steps 2-4 keep their own in-wizard step-back button instead
(moving between wizard steps, not pages).

### Input validation (global)
`Filters/ValidateInputFilter.cs` (global, 2026-10-13) answers 400 before an action runs when:
- a `date`/`startDate`/`endDate` query argument, or a `Date`/`StartDate`/`EndDate` string property on a request DTO, isn't an exact `yyyy-MM-dd` (years 2000–2100). Endpoints still call `DateTime.Parse`, which turned "2026-02-30" into a 500 before this.
- a `Notes` property is over 2000 characters, or any `*Name` property is over 200.

It checks only action arguments whose type is in this assembly (our DTOs), plus plain string arguments. `AvailabilityService` offers no slots more than `MaxDaysAhead` (365) days out. Booking requires a non-blank `customerName`. Settings rejects a blank business name. Items go through `AdminController.ItemInputError` on create *and* edit: names, a duration of at most 24 h, and a price between 0 and 1,000,000. `SlugValidator` reserves every top-level frontend route, including `platform-admin`, `request-business-account` and `wa-link`, plus `admin-platform`, which `App.tsx` redirects to `/platform-admin` (the swapped spelling used to load as a storefront and 404). Keep it in sync with `App.tsx`.

### Uploads are checked (UploadScan)
Every file goes through `UploadScan.TakeAsync` after the upload's own rules and before it is saved (owner, 2027-01-02);
save what it returns, not the file that came. A new upload endpoint must call it and be added to `UploadScanTests`.
1. Viruses: documents and videos, `ClamVirusScan` (ClamAV, started per scan to save memory, the
   owner's choice; `VirusScan:Enabled`, off in Development).
2. A clean copy of every picture, without hidden code or location (`UploadPictures.CleanAsync`, ffmpeg). Off in Development.
3. Sexual or violent: `UploadPictures` gets up to 20 pictures out of a file (stills of a video, pages of a PDF, photos in
   Office files), `OpenAiPictureCheck` (free) judges each one. Off without a key.
Refused: 400. Couldn't be checked: 503, never let through. Not checked: sound, text, and files customers send on
WhatsApp itself. The server needs `ffmpeg`, `pdftoppm`, `clamscan` and `freshclam` (`backend/railpack.json`).

### Background sends (NotificationQueue)
Best-effort WhatsApp/email sends no longer run inside the request (QA run 2: an owner cancel that
offered the slot to the waitlist took ~8s waiting on the bridge). An action adds them to the
scoped `NotificationOutbox` (`AddWhatsApp`/`AddOwnerEmail`); the global `DispatchNotificationsFilter`
hands them to the singleton `NotificationQueue` after the action ran (so after its SaveChanges), or
drops them if it threw; `NotificationWorker` (hosted) runs them, up to 4 at once, each in its own DI
scope. A job must not capture request-scoped services, only data. Queued so far: booking
confirmations (customer and owner bookings), the owner's cancellation-approval WhatsApp/email,
and the first waitlist message after a cancel/reschedule (the entry is
marked `NOTIFIED` in the request; a failed send puts it back to `WAITING` for `WaitlistQueueWorker`).
Still in the request: login/verification codes, platform-admin emails (their result is shown),
cron reminders and the waitlist worker's own sends. Jobs queued at shutdown are lost.
Tests run jobs inline (`Notifications__Inline=true`, set by `TestWebApplicationFactory`, whose
`inlineNotifications: false` runs the real queue -- `BackgroundNotificationTests`, non-parallel).

**Customer notices for owner actions** (`Services/CustomerNotifier.cs`, queued the same way): the
owner cancelling (`whatsapp.ownerCancelled`, link to the storefront), rescheduling
(`whatsapp.ownerRescheduled`, old and new time + the magic link), keeping a cancellation request
(`whatsapp.cancellationDeclined`) or cancelling/replacing one (`whatsapp.cancellationApproved`)
messages the customer; replacing also confirms the booking to the new customer. A cancel of an
appointment that's already over sends nothing. Each request takes `notifyCustomer` (default true;
`keep` takes it as a query parameter), the "Let the customer know on WhatsApp" checkbox in
`CancelOptionsModal`/`RescheduleModal`, shown only when the business has a linked number. Language:
the customer's `LastMessageLanguage` (account matched by phone too), else `Language`.
Owner-booked confirmations go through it as well. The customer's own booking confirmation (after the
pending chat link's language) and the cron reminders use the same rule (QA run 4; they used `Language`). Creating a recurring series sends one `whatsapp.ownerBookedSeries` with its booked upcoming dates (`notifyCustomer` on the create body, QA run 11 ST-62). Deleting a recurring series sends one
`whatsapp.ownerCancelledSeries` listing every cancelled upcoming date (`DELETE /api/admin/recurring/{id}?notifyCustomer=`,
the checkbox in the delete confirm via `ConfirmDialog`'s `checkbox` option).

### No native dialogs on customer pages
Customers mostly arrive through WhatsApp links, i.e. inside WhatsApp's in-app browser, which
silently blocks `window.confirm()`/`alert()` (confirm returns false, so the action just does
nothing). Customer-facing confirmations use `components/customer/InlineConfirm.tsx` (on-page
Yes/No) instead — cancelling an appointment (`AppointmentCard`, `AppointmentPage`) and deleting a
review (`BusinessReviews`) — and surface the server's error text on failure rather than failing
silently. Admin pages use the same idea as a dialog: `components/ConfirmDialog.tsx`'s
`useConfirmDialog(lang)` returns an async `ask(message, { yesLabel, noLabel })` plus the element to
render — no `window.confirm()` anywhere in the frontend.

**Unsaved edits**: `components/admin/useUnsavedChangesGuard(dirty, lang)` asks before leaving a page
with unsaved changes (in-app navigation via `useBlocker`, reload/close via `beforeunload`; signing out
is never blocked). Used by Settings and the service form (which also asks before
closing its modal). `useBlocker` needs a data router, so `App.tsx` uses `createBrowserRouter`, not
`<BrowserRouter>`, and component tests of these pages render through `createMemoryRouter` + `RouterProvider`.

### Database
EF Core + Npgsql. Dev DB: `barbersaas_dev` (appsettings.Development.json). Prod DB: `barbersaas` (appsettings.json). Auto-migrates in Development on startup.  
All times stored as `"HH:MM"` strings — zero-padded so string comparison is safe.  
Migrations run roughly: `InitialCreate` ... `AddPlatformAdminAndActivityLog` ... `AddWhatsAppBookingFlow`
... `AddBusinessTypeAndModel` → `RenameBarberToBusiness` → `GeneralizeServiceToItem` (the
multi-vertical rename) → `AddBusinessOwnerRequests` → `AddReviews` (adds `Reviews` +
`Businesses.RatingCount`/`RatingAverage`) → `AddBusinessDiscoveryFields` (adds
`Businesses.City`/`AddressLine`/`MapUrl`/`IsListed` + indexes) → `AddCustomerOtp` (adds the
`CustomerOtps` table for phone+OTP login) → … → `AddConversationShownItemIds` (2026-10-13) → `AddAppointmentIsWaitlistCarrier` (2026-10-18) → `AddChatMessages` → `AddChatAttachments` → `AddQuickReplies` → `AddAppointmentAttendance` (2026-10-25) → `AddBusinessPaidUntil` (2026-10-31) → `AddTermsConsent` (2026-11-11: `TermsAcceptedAt`/`TermsVersion` on `Businesses` and `BusinessOwnerRequests`; both sign-up APIs refuse a body without `acceptedTerms: true`) → `AddSupportTickets` (2026-11-14: `SupportTickets` + `SupportTicketMessages`), the latest as of this writing. Production does **not** auto-migrate (`db.Database.Migrate()` runs only when
`IsDevelopment()`); a migration-bearing deploy must apply it via the Railway Postgres tunnel
**before** the code push, not after (see [Deployment (Railway)](#deployment-railway)) — skipping
that ordering has caused multiple prod outages.

### Configuration (`backend/appsettings.json`)
```
ConnectionStrings:Default   PostgreSQL connection string (prod: barbersaas)
Jwt:Issuer                  barbersaas-api
Jwt:Audience                barbersaas-frontend
AppUrl                      Public frontend URL (used in WhatsApp message links, including booking-link tokens)
AllowedOrigin               CORS allowed origin (frontend URL)
RecurringGeneration:HorizonWeeks   How many weeks ahead RecurringAppointmentService keeps generated (optional, defaults to 8)
BackendUrl                  Public backend URL (used to build Cardcom's WebHookUrl callback -- must be a URL Cardcom's servers can reach, unlike AppUrl which points at the frontend)
Cardcom:TerminalNumber      Cardcom terminal number -- billing is disabled (503) until this is set
Cardcom:ApiName             Cardcom API name (sent on LowProfile/Create and GetLpResult)
Cardcom:ApiPassword         Cardcom API password (sent on the recurring token-charge call only, not on LowProfile/Create)
Cardcom:MonthlyAmount       Subscription amount in ILS, as a string (default "79", owner 2027-01-02)
Cardcom:DocumentType        Document Cardcom makes with each payment: Receipt (default, exempt dealer), TaxInvoiceAndReceipt (authorised dealer), empty for none
Billing:StartsOn            Day subscriptions open, yyyy-MM-dd. Empty = off, even with the Cardcom keys set
Billing:GraceDays           Days a refused card is retried, business working, before it stops taking bookings (default 7)
Support:Email               Owner Support page contact email; new tickets and owner replies are emailed here (default the project email; blank = no email)
Support:Phone               Phone shown on the owner Support page (optional, blank hides it)
Platform:AdminNotificationEmail   Where BusinessOwnerRequestsController emails a best-effort notification on new signup requests (optional -- silently skipped if unset)
WhatsAppBridge:Url          Base URL of the whatsapp-bridge service (its Railway private URL in production, e.g. http://localhost:3001 locally)
WhatsAppBridge:Secret       Shared secret between this backend and whatsapp-bridge (checked on both ends, same pattern as CronSecret)
OpenAI:ApiKey               Turns on the picture check of uploads (OpenAiPictureCheck)
Moderation:ApiKey           OpenAI key for checking uploads only (UploadScan); falls back to OpenAI:ApiKey, and without either uploads are not checked
VirusScan:Enabled           Scans documents and videos with ClamAV and keeps its list up to date in uploads/virus-list (on in appsettings.json)
Moderation:Limits:{name}    Score (0-1) from which an upload is refused for one category, e.g. Moderation__Limits__sexual (optional, see OpenAiPictureCheck)
OpenAI:Model                Chat model to use (optional, defaults to "gpt-4o-mini" -- check current OpenAI model availability/pricing before relying on this default)
Gmail:ClientId               OAuth2 client ID for the platform-admin owner-email composer's Gmail sender (GmailApiEmailSender) -- a "Web application"-type OAuth client (Desktop-app type won't let the OAuth Playground register a redirect URI for the one-time token step)
Gmail:ClientSecret           OAuth2 client secret paired with Gmail:ClientId
Gmail:RefreshToken           Long-lived refresh token for the Gmail account owner-emails are sent from, obtained once via https://developers.google.com/oauthplayground (gear icon -> "Use your own OAuth credentials" -> scope gmail.send -> Authorize -> Exchange authorization code for tokens); the OAuth app must be published ("In production") BEFORE creating the token, since tokens issued in "Testing" expire after 7 days. Google shows an "unverified app" warning during sign-in: Advanced -> Go to (app name)
Gmail:FromEmail               The Gmail address the refresh token was issued for (the actual From on sent mail)
OwnerEmail:Provider           "brevo" sends owner emails through BrevoOwnerEmailSender instead of Gmail (needs Brevo:ApiKey and OwnerEmail:FromEmail, else Gmail stays). Set it only after Brevo has verified the domain
OwnerEmail:FromEmail          From address on your own domain, for the Brevo path
OwnerEmail:ReplyTo            Where replies go on the Brevo path (optional), since the From address has no inbox
```

`Jwt:Secret`, `CronSecret`, `Twilio:AccountSid`/`Twilio:AuthToken`, `Twilio:FromNumber`, `WhatsAppBridge:Secret`, `OpenAI:ApiKey`, and `Gmail:ClientId`/`ClientSecret`/`RefreshToken`/`FromEmail` are **not** in `appsettings.json` — there's no default, so the app fails fast (or, for the Twilio/bridge/Gmail values, simply can't validate/send) if they're missing rather than silently falling back to a guessable value. `Twilio:FromNumber` is a platform-level SMS-capable Twilio number for the phone+OTP customer login code (`TwilioOtpSender`) — separate from WhatsApp entirely. `Twilio:AccountSid`/`Twilio:AuthToken` back the dormant legacy WhatsApp path only (see the whatsapp-chatbot skill) — nothing in production currently uses them for WhatsApp.
- **Local dev**: stored in the `dotnet user-secrets` store for `backend/BarberSaas.Api.csproj` (`UserSecretsId` in the `.csproj`, values live outside the repo at `%APPDATA%\Microsoft\UserSecrets\<id>\secrets.json`). `dotnet run` loads them automatically in Development. **The test suite forces dummy `Gmail:*` env vars in `TestWebApplicationFactory`'s constructor specifically to shadow these** (same reasoning as its `Resend:ApiKey` override) — a developer's real local Gmail secrets would otherwise leak into test runs via the shared `UserSecretsId`.
- **Production**: supply via environment variables (`Jwt__Secret`, `CronSecret`, `Twilio__AccountSid`, `Twilio__AuthToken`, `Twilio__FromNumber`, `WhatsAppBridge__Url`, `WhatsAppBridge__Secret`, `OpenAI__ApiKey`, `OpenAI__Model`, `Gmail__ClientId`, `Gmail__ClientSecret`, `Gmail__RefreshToken`, `Gmail__FromEmail`) or `appsettings.Production.json` (gitignored) — never commit real values.
- Rotating `Jwt:Secret`/`CronSecret` invalidates all existing JWTs/cron callers signed with the old value — expected, not a bug.

**Email delivery** (`Services/IEmailSender.cs` + implementations) — precedence decided once at
startup in `Program.cs`, only one sender is ever active: **Brevo** (`Brevo:ApiKey` set;
`Brevo:FromEmail` must be a sender verified in Brevo's dashboard via a 6-digit code — no domain
needed, and it's the only option here that can reach *arbitrary* recipients without one) >
**SMTP** (`Smtp:Username`+`Smtp:Password` both set — e.g. Gmail with an app password; **confirmed
non-viable on Railway** below the Pro plan, which blocks outbound SMTP ports 25/465/587/2525
entirely — works fine for local dev, where no such restriction applies) > **Resend**
(`Resend:ApiKey` set; without a verified domain, delivers only to the Resend account owner's own
address) > `DevEmailSender` (no-op, logs only — used by the test suite and any environment with
none of the above configured). See [Deployment (Railway)](#deployment-railway) for the SMTP-port
finding and current production state.
