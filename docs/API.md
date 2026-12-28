# Samadhan API

Local base URL `http://127.0.0.1:5000/api`. JSON success responses contain `{ "success": true, "data": {} }`. Failures contain `{ "success": false, "error": { "code": "...", "message": "..." } }`. Some errors include structured details. Protected requests use `Authorization: Bearer <accessToken>`. Pagination starts at page 1. Use the Zod schemas in [server/src/modules](../server/src/modules) for field limits and the corresponding route modules for middleware.

## Health and accounts

| Method and path | Access and behavior |
| --- | --- |
| GET `/health` | Liveness, version, database state, ready flag and a preview flag on the disposable server |
| GET `/health/ready` | Returns 503 `DATABASE_UNAVAILABLE` while disconnected. Data routes use the same gate. |
| POST `/auth/register` | Name, email, phone, password, language and role `CONSUMER` or `PROVIDER` |
| POST `/auth/login` | Email and password. Returns user, access token and refresh token. |
| POST `/auth/refresh` | Pass the refresh token in the bearer header. Password changes and account suspension invalidate old sessions. |
| GET `/auth/me`, PATCH `/auth/profile` | Signed-in profile. Patch `emailUpdates` to manage opted-in activity messages. |
| POST `/auth/change-password` | Signed-in user, `currentPassword` and `newPassword` |
| POST `/auth/switch-mode` | Signed-in user, legacy `mode` preference |
| GET `/auth/email/options` | Public. Check `available` before offering email features. |
| POST `/auth/email/request`, POST `/auth/email/verify` | Signed-in verification. Request a code then submit `code` as a six-digit string. |
| POST `/auth/password/request`, POST `/auth/password/reset` | Send `email` to request a code. Submit `email`, `code`, `newPassword` to reset. Codes are single-use and expire after ten minutes. |
| POST `/uploads/image` | Signed-in multipart upload, one `image` file. Associate only uploads owned by the caller. Unconfigured storage returns 503. |
| GET `/notifications`, GET `/notifications/unread-count` | Signed-in user's notifications |
| PATCH `/notifications/:id/read`, POST `/notifications/read-all` | Mark one's own notifications read |
| GET `/wallet`, GET `/wallet/txns` | Historical records for the signed-in user. New reports and bookings have no top-up or checkout endpoints. |

## Assistant

`POST /assistant/chat` accepts a `message` of 1–600 characters, optional `language` (`en` or `hi`), `useAI` (defaults to false) and optional `context` copied from the last reply. It returns a `kind`, `source` and `context` with relevant results or a draft. Personal activity requires a valid session. The assistant cannot publish, escalate, book or change an account. The server accepts only known context fields and does not store a conversation.

## Civic issues

| Method and path | Behavior |
| --- | --- |
| GET `/issues/meta`, GET `/issues` | Public categories and targets, paginated reports. Filter with `scope` (LOCAL or GENERAL), `q`, `category`, `state`, `city`, `importance`, `status`, `thresholdReached` or `lang`. |
| GET `/issues?includeExamples=true` | Adds a separate `examples` array of up to four bilingual, read-only complaint examples on the first page. Supports general scope and category filtering. Searches, local scope and status filters omit examples. They have no public IDs and do not affect report totals. |
| GET `/issues/stats/locations`, GET `/issues/stats/partners`, GET `/issues/trending` | Public location totals, resolutions and supported campaigns |
| GET `/issues/map` | Public. Supply all of `west,south,east,north` or none. Maximum span is 40 degrees per axis. Filter by category, status and minTier. Check `truncated` and zoom for detail. Map rows may include `titleHi` and `cityHi`. Area rows in `/issues/stats/locations` may include `cityHi`. The UI uses translated labels where available and omits the explicit `lang` content filter to preserve counts. |
| GET `/issues/:issueId`, GET `/issues/:issueId/supporters` | Details, timeline, public supporter names on local reports only. Rejected reports are restricted. |
| GET `/issues/:issueId/social`, GET `/social/issues/:issueId/social` | Confirmed publications only. POST `/social/:postId/click` records a share interaction. The HTML card at `/i/:id` lives outside the API prefix. |
| GET `/issues/mine`, GET `/issues/mine/supported` | Signed-in user's reported and supported issues |
| POST `/issues/assist` | Signed in. Send description, optional scope, title and language `en` or `hi`. Returns editable writing suggestions, category, importance and missing details. No issue is created. |
| POST `/issues` | Signed in. Create a free report and first vote atomically. Example below. A 409 `DUPLICATE_FOUND` includes `error.existingIssue`. Support it or explicitly set `force` for a distinct problem. |
| POST `/issues/:issueId/escalate` | Reporter only. Send `{"confirm":true}` for an open general complaint. Returns `requestedAt` and `idempotent`. Repeats reuse the first request. This records a review request without changing issue status. |
| POST `/issues/:issueId/support` | Signed in. Supply only `idempotencyKey`. One vote per account. A target queues review and notification work. |
| POST `/issues/:issueId/flag` | Signed in. Send reason and optional comment. Open flags block external delivery. |
| POST `/issues/:issueId/transition` | Send `status` and `note`. The state machine enforces the actor and allowed transition. Only the reporter can reopen within the resolution window. |
| POST `/issues/:issueId/resolve` | Authorized reporter or admin. Supply solverType, organizationName and resolutionDetails. Promotion is admin-controlled. |

```json
{
  "title": "Pothole at the public library crossing",
  "description": "A pothole near the public library has blocked traffic since yesterday.",
  "category": "BROKEN_ROADS",
  "importance": "SMALL",
  "language": "en",
  "location": {
    "coordinates": [77.58407, 12.92762],
    "address": "Public library crossing",
    "city": "Bengaluru",
    "state": "Karnataka"
  },
  "idempotencyKey": "report-b09afb58-b76a-423c-99aa-dcb707065494"
}
```

Coordinates use longitude first. Generate a unique key of 8–100 characters per report, support or booking action. Reuse it only for retries of that action.

### General complaints

Choose `scope: "GENERAL"` and include `topic` (2–120 characters), `desiredOutcome` (5–400), title, description and idempotency key. Categories are `SCHOLARSHIPS_BENEFITS`, `EDUCATION_ADMIN`, `GOVERNMENT_SERVICES`, `PUBLIC_POLICY` and `OTHER`. Omit location and photos. Topic, text and outcome are public. Profile names and supporter identities are withheld from the public. Keep personal identifiers out of the text. Similar reports are compared within a category by normalized topic and title.

The owner can request escalation before reaching the support target. A moderator must acknowledge or start work, resolve open flags and manually select a matching active GENERAL contact. Only one email is queued. The detail response includes `viewer.canEscalate`, `issue.reviewRequestedAt` and a public delivery summary under `escalation`. SIMULATED means no delivery to the intended recipient. Social sharing requires explicit `allowSocial: true` at creation, the support goal and manual approval. General complaints never go to location matching, map pins or webhooks.

## Local services

Accounts provisioned for private booking tests have a server-controlled `isPractice` flag. Login uses the same `/auth/login` route and access checks as a regular account. Their `/helpers/search` and assistant results contain only the private test listings. Test members can exercise scheduling, acceptance, cancellation, confirmation and reviews with one another. Test listings never appear in public search. No contact details or real-world requests are involved. Other public actions by these accounts return 403 `PRACTICE_ONLY`.

| Method and path | Behavior |
| --- | --- |
| GET `/helpers/meta`, GET `/helpers/search`, GET `/helpers/:helperId` | Public directory, filters and verified profiles. Search supports text, category, geographic and sorting options. Sample listings are excluded. A Mesra query requires confirmed campus coverage. Providers opt in with `servesBitMesra` and admin approval requires `campusReviewedAt` equal to the reviewed record’s `updatedAt`. |
| POST `/helpers`, GET `/helpers/me/dashboard`, PATCH `/helpers/me` | Register a listing, manage your own profile, schedule and availability. Approval is required for public visibility. |
| GET `/helpers/mine/connected`, POST `/helpers/:helperId/connect` | Signed-in contact history and quota-controlled contact reveal |
| POST `/helpers/:helperId/review`, POST `/helpers/:helperId/flag` | Review requires a completed booking. Send rating 1–5 and optional comment. A provider flag takes a reason. |
| GET `/bookings/availability` | Signed in. Send `helperId` and optional `scheduledDate` in YYYY-MM-DD. Choose a returned slot in India Standard Time. |
| POST `/bookings` | Signed in. Send `helperId`, `serviceTitle`, `scheduledDate`, `timeSlot`, `serviceAddress` with an address, `idempotencyKey` and optional category, notes and quoted `amountPaise`. The server uses the provider rate in integer paise. A customer and a provider may each reserve one visit per slot. A competing reservation returns 409 `BOOKING_SLOT_TAKEN`. |
| GET `/bookings/mine`, GET `/bookings/provider`, GET `/bookings/:bookingId` | Scoped lists and detail. Exact visit address and booking contacts are withheld while pending. |
| POST `/bookings/:bookingId/transition` | Send `status` and optional `note`. Providers accept or reject, start at the booked time and request confirmation. The customer confirms completion or sends work back. Acceptance checks hours and service area again. Cancellation and expiration release reservations. Expired direct requests are ignored in availability and released on demand. |

The normal route is `PENDING → ACCEPTED → IN_PROGRESS → AWAITING_CONFIRMATION → COMPLETED`. Services are settled directly between customer and provider. Samadhan records no charge or commission for new bookings.

## Admin and jobs

All `/admin` routes require an active administrator.

| Method and path | Behavior |
| --- | --- |
| GET `/admin/dashboard`, GET `/admin/audit`, GET `/admin/audit/actions` | Indicators, integration readiness, queues and audit events |
| GET `/admin/issues`, GET `/admin/issues/:issueId` | Review list and case file. Use `reviewRequested=true` to show open requests for escalation. |
| POST `/admin/issues/:issueId/brief` | Read-only moderator summary and checks. Optional `language` is en or hi. |
| POST `/admin/issues/:issueId/transition`, POST `/admin/issues/:issueId/flags/dismiss` | Apply a lifecycle transition or dismiss flags. Eligibility is checked again before delivery. |
| PATCH `/admin/issues/:issueId/authority`, POST `/admin/issues/:issueId/authority-reply` | Assign `authorityId` or null, or record a response with `message`. |
| POST `/admin/issues/:issueId/recheck-tiers` | Recheck threshold claims with duplicate protection |
| GET/POST `/admin/authorities`, PATCH `/admin/authorities/:id` | Department inboxes, categories, aliases and handles. GENERAL contacts have no city keys or fallback routing. Scope is fixed at creation. |
| GET `/admin/dispatch`, POST `/admin/dispatch/:logId/retry` | Email and webhook delivery log, retry confirmed failures |
| GET `/admin/social`, PATCH `/admin/social/settings` | Filter by issueId, status or platform. Update `socialPublishMode` to `REVIEW` or `AUTO`. |
| POST `/admin/social/:postId/publish`, `/retry`, `/regenerate`, `/takedown` | Per-post actions. Regeneration creates a review draft. Takedown requires a reason. |
| GET `/admin/helpers`, PATCH `/admin/helpers/:helperId` | Provider verification, rejection and visibility |
| GET `/admin/users`, GET/PATCH `/admin/users/:userId` | Member lookup and suspension or reactivation via `isActive` |
| GET/PATCH `/admin/settings`, GET/PATCH `/admin/categories` | Thresholds, duplicate rules, lifecycle window, demo mode and enabled categories |

`SIMULATED` means a preview. `SUBMITTED` means a publisher accepted a queued request. `POSTED` indicates confirmed publication. Never replay an `UNCERTAIN` delivery automatically. Inspect the external provider first.

POST `/internal/jobs/:job` uses `X-Cron-Secret`, independently of user authentication. The allowed names and schedules are in the [deployment guide](DEPLOYMENT.md).
