# Backlog

Work top to bottom. One task (T-number) per pull request. From T04 on, each task is split into small steps of about 5–10 minutes' work (roughly 50–150 changed lines). A builder run does at most two steps, ticking each step on the task's branch as it finishes and pushing straight away, so a run cut off by usage limits loses at most one step. When every step of a task is ticked, tick the task, add the PR link and mark the PR ready for review. If a step turns out bigger than about 10 minutes, split it into smaller steps here and do only the first. Mark `[blocked: reason]` if stuck. The owner may reorder this list at any time; the order here wins.

## Phase 1 — Foundations

- [x] **T01 Monorepo scaffold.** pnpm workspaces with `apps/mobile` (Expo, TypeScript), `apps/api` (NestJS), `apps/admin` (Next.js), `packages/shared`. ESLint, Prettier, TypeScript strict, `.env.example`, root scripts `lint`, `typecheck`, `test`. A health-check endpoint and one passing test per package. PR: https://github.com/sarthk/uk-dating-app/pull/2
- [x] **T02 CI.** GitHub Actions workflow running install, lint, typecheck and tests on every pull request. Depends on T01. PR: https://github.com/sarthk/uk-dating-app/pull/3
- [x] **T03 Local database.** Postgres + PostGIS via Docker Compose (and Supabase CLI config if simpler), migration tooling, first migration for `users`, `profiles`, `photos`, `verifications`, `preferences`. Seed script with 50 fake Leeds users. Depends on T01. PR: https://github.com/sarthk/uk-dating-app/pull/4
- [x] **T04 Encryption and RLS.** Column encryption for gender, orientation and verification result; row-level security policies; tests that one user cannot read another's private fields. Depends on T03. PRs: https://github.com/sarthk/uk-dating-app/pull/6, https://github.com/sarthk/uk-dating-app/pull/7
  - [x] T04.1 Encryption helper (AES-GCM, key from env, dev key in `.env.example` only) with unit tests.
  - [x] T04.2 Encrypt gender, orientation and verification result columns; tests.
  - [x] T04.3a App role, `app_current_user_id()` and a `withUser` helper; owner-only row-level security on `profile_private` and `verifications`; tests that one user cannot read another's special category data.
  - [x] T04.3b Owner-only row-level security and column grants on `users`, `profiles`, `preferences` and `photos` (users cannot set their own status, photo moderation status or AI score); tests.

## Phase 2 — Getting in

- [x] **T05 Phone OTP auth.** Depends on T03. PRs: https://github.com/sarthk/uk-dating-app/pull/8, https://github.com/sarthk/uk-dating-app/pull/9, https://github.com/sarthk/uk-dating-app/pull/10, https://github.com/sarthk/uk-dating-app/pull/11, https://github.com/sarthk/uk-dating-app/pull/20, https://github.com/sarthk/uk-dating-app/pull/21
  - [x] T05.1 SMS provider interface and mock.
  - [x] T05.2a UK mobile number normalisation to E.164 as a pure function in `packages/shared`, with tests.
  - [x] T05.2b `otp_challenges` table and an OTP service: keyed phone hash, 6-digit code, hashed code and expiry stored, code sent through the SMS provider; tests.
  - [x] T05.2c `POST /auth/otp` endpoint with input validation; end-to-end test.
  - [x] T05.3a `OtpService.verifyCode`: checks the code against the newest open challenge, honours expiry, allows at most 5 wrong attempts, single use (closes the challenge on success), safe under concurrent requests; tests.
  - [x] T05.3b Session tokens: `SessionTokens` (`jose`, HS256, key `SESSION_JWT_KEY` from env, dev key in `.env.example` only, refused in production). Member tokens last 7 days; sign-up-only tokens last 30 minutes; tests.
  - [x] T05.3c `POST /auth/verify`: returns a member token for an existing member, or a sign-up-only token for a new number (no `users` row until the date of birth is known in T06); tests.
  - [x] T05.3d Auth guard and `@CurrentUser()` decorator that reject missing, bad, expired and suspended-user tokens, and sign-up-only tokens on member routes; tests.
  - [x] T05.4a Per-number limit on code requests (at most 3 per 10 minutes, counted from `otp_challenges`, so it holds across API instances); `POST /auth/otp` answers 429 with the same body for known and unknown numbers; tests.
  - [x] T05.4b Per-client-address limiter on `POST /auth/otp` and `POST /auth/verify` (fixed window, config via env, 429 with `Retry-After`); abuse-case tests (code guessing across resends, enumeration, flooding one number).
  - [x] T05.4c Review fixes: daily cap of 10 codes per number in the same atomic upsert (new migration, e2e test across several 10-minute windows); per-address limiter keys IPv6 clients by /64 prefix, with unit tests.
- [x] **T06 18+ age check.** Depends on T05. PR: https://github.com/sarthk/uk-dating-app/pull/22
  - [x] T06.1 Pure 18+ date-of-birth rule in `packages/shared` with tests.
  - [x] T06.2a Age-assurance interface and mock (outcome: adult, under age or unconfirmed; mock derives it from the declared date of birth); production refuses to start without a real provider.
  - [x] T06.2b `POST /auth/signup`: sign-up-only token plus date of birth; under-18 or unconfirmed is refused and no `users` row or date of birth is stored (date of birth never logged; the only thing kept is the T06.3a lockout marker); an adult gets a `users` row and a member token; tests.
  - [x] T06.2c Adult gate: member routes re-check the stored date of birth and refuse anyone under 18, so no under-18 account can reach other profiles; tests.
  - [x] T06.3a Under-18 lockout (issue #23): an under-18 refusal locks that phone number out of sign-up for 30 days (`UNDER_18_LOCKOUT_DAYS`); only a keyed phone-hash marker with an expiry is stored, never the date of birth; same refusal whatever date is tried next; tests.
  - [x] T06.3b Real age assurance sits in the face check (issue #23): the vendor can report `under_age`; that member is suspended, never verified, and queued for review; the declared-date check stays a self-declaration gate; tests.
- [x] **T07 Face check flow.** Depends on T06. PR: https://github.com/sarthk/uk-dating-app/pull/26
  - [x] T07.1 Verification vendor interface and mock; `POST /verification/session`.
  - [x] T07.2a Result recording: `verification_reviews` queue table (no member access); `VerificationService.recordResult` stores the encrypted result once, a pass makes a pending member verified, a fail queues a review, all in one statement; tests.
  - [x] T07.2b Vendor result endpoint: the vendor's result is delivered to the API, checked with a shared secret (mock provider), and passed to `recordResult`; tests.
  - [x] T07.3 Visibility gate: only verified users appear in any profile query; tests.
- [x] **T08 Mobile onboarding screens.** Depends on T05–T07. PR: https://github.com/sarthk/uk-dating-app/pull/36
  - [x] T08.1a Mobile auth API client (`requestCode`, `verifyCode`) using the shared schemas; member-safe error messages; tests.
  - [x] T08.1b Navigation skeleton (Expo Router groups for sign-in and onboarding) and the phone number screen against the client; accessibility label tests.
  - [x] T08.1c Code screen: verify, route to date of birth (new number) or the app (member); resend and error states; accessibility label tests.
  - [x] T08.2a Date-of-birth screen (DD/MM/YYYY, calls `signUp`, shows the under-18 and lock-out refusals); accessibility label tests.
  - [x] T08.2b Consent screens for special category data.
  - [x] T08.3a Mobile verification client (`startSession`) with member-safe error messages; tests.
  - [x] T08.3b Face check screen (mock camera step, then the result); accessibility label tests.

## Phase 3 — Profiles and matching

- [x] **T09 Profile API and screens.** Depends on T08. PR: https://github.com/sarthk/uk-dating-app/pull/44
  - [x] T09.1 `GET /me` and `PATCH /me` with validation; relationship goal required.
  - [x] T09.2 Prompts, interests and availability fields.
  - [x] T09.3a Per-field visibility settings for gender and orientation (everyone, matches, only me; default only me): shared schema and a pure `canViewerSee` rule, saved and returned by `PATCH /me` and `GET /me`; tests.
  - [x] T09.3b Self-described gender and orientation in `PATCH /me` and `GET /me`: stored encrypted, refused unless the member has a current consent for that field; tests.
  - [x] T09.4a Mobile profile client (`load`, `save` for `GET /me` and `PATCH /me`) with member-safe error messages; tests.
  - [x] T09.4b Profile editor screen: name, bio and relationship goal, with load, save and error states; accessibility label tests.
  - [x] T09.4c Profile editor: prompts, interests and availability; accessibility label tests.
  - [x] T09.4d Profile editor: gender and orientation in the member's own words, each box shown and sent only with consent for that field; accessibility label tests.
  - [x] T09.4e Profile editor: who can see gender and orientation (only me, matches, everyone); accessibility label tests.
- [x] **T10 Photos.** Depends on T09. ([PR #47](https://github.com/sarthk/uk-dating-app/pull/47))
  - [x] T10.1 Storage interface with local mock; `POST /photos` (raw JPEG, PNG or WebP body up to 5 MB, type read from the file's own bytes, first free slot of 6, always starts pending).
  - [x] T10.2a Moderation interface and mock (including AI-generated score) and the pure rule that approves or rejects a photo (AI-generated or unsafe is rejected); production refuses to start without a real vendor; tests.
  - [x] T10.2b Run moderation on upload: store the status and score through a service-role update, return the real status from `POST /photos`; rejected photos never served to anyone and removed from storage; tests.
  - [x] T10.2c Strip EXIF and location metadata from each photo before it is stored (cut out of the file without re-encoding; damaged files refused with 400); must be done before any real storage adapter is wired.
  - [x] T10.3a Mobile photos client: upload one photo to `POST /photos` with member-safe error messages; tests.
  - [x] T10.3b Photos screen: choose 3–6 photos from the library (`expo-image-picker`), upload each, show checking, approved and rejected states; accessibility label tests.
  - [x] T10.3c Reach the photos screen from the profile set-up, and say that at least 3 approved photos are needed; test.
  - [x] T10.4 Review fixes: rejected photos, and photos that could not be checked, are deleted with their file so they never use a slot (503 to retry); iPhone picks return JPEG; the full-slots message no longer offers removal.
- [x] **T11 Preferences.** Depends on T09. PR: https://github.com/sarthk/uk-dating-app/pull/48
  - [x] T11.1a Shared preferences schema: age range 18–99, distance 1–100 km, goals, up to two dealbreakers from a fixed list; defaults; tests.
  - [x] T11.1b `GET /me/preferences` and `PUT /me/preferences`: validated, saved under row-level security, defaults when none saved; tests.
  - [x] T11.2a Mobile preferences client and provider (load and save, plain-English errors); tests.
  - [x] T11.2b Mobile preferences screen: age range, distance, goals, up to two dealbreakers, reached from profile set-up; tests.
- [x] **T12 Matching rules (shared package).** Depends on T11. PR: https://github.com/sarthk/uk-dating-app/pull/49
  - [x] T12.1 Candidate filter: verified only, preferences, distance, blocks; tests.
  - [x] T12.2 Scoring and picking 6–10 candidates; payment status never used; tests.
  - [x] T12.3 Plain-English reason for each candidate; tests.
- [x] **F50 Who members want to meet (issue #50, decided in `DECISIONS.md`).** PR #51. Depends on T12. Must be merged before T13.
  - [x] F50.1 Shared: `MeetingPreference` (own category and who they want to meet) with its Zod schema; `filterCandidates` applies it both ways and leaves out members who have not set it; tests.
  - [x] F50.2a Migration for encrypted `match_category` and `want_to_meet` in `profile_private`; save and load in `special-category.ts`; withdrawing `orientation` consent deletes them; tests.
  - [x] F50.2b `GET /me/meeting-preference` and `PUT /me/meeting-preference` (refused without current `orientation` consent); tests.
  - [x] F50.3a Mobile: updated orientation consent wording (covers who they want to meet) and bumped `CONSENT_WORDING_VERSION`; test.
  - [x] F50.3b Mobile: API client for `GET`/`PUT /me/meeting-preference`; tests.
  - [x] F50.3c Mobile: screen for the two choices, reached from profile set-up; accessibility label tests.
- [x] **T13 Daily batch job.** Depends on T12 and F50. PR #54.
  - [x] T13.1a `daily_batches` table (one row per member per day; members read only their own, only the server writes); tests.
  - [x] T13.1b Batch builder: load verified members, preferences, meeting preferences and blocks, run `pickDailyCandidates` and the reasons, store one batch per member per day (safe to run twice); tests.
  - [x] T13.1c BullMQ queue wrapper with a 04:00 UK-time daily schedule and an in-memory queue for dev and tests; Redis URL from `REDIS_URL` (required in production); tests.
  - [x] T13.1d `MatchingModule`: wire `DailyBatchService` to the queue so the daily job builds batches for every verified member; end-to-end test with the in-memory queue.
  - [x] T13.2 `GET /matches/daily`: today's batch for the signed-in member (UK date), each card with its reason and approved photos; picks who are no longer verified are dropped by row-level security; tests.
  - [x] T13.2b Show each candidate's age on the card (needs a safe way to read age without exposing date of birth).
  - [x] T13.3a Mobile client for `GET /matches/daily` with a context provider; tests.
  - [x] T13.3b Mobile "Today" screen with a reason on each card (loading, empty, error and retry states), linked from the profile screen; tests.
- [ ] **T14 Likes and who-liked-you.** Depends on T13.
  - [ ] T14.1a `likes` table (one like per pair, comment up to 300 characters); row-level security so members read only likes they sent or received from visible members, and can only like a visible member as themselves; tests.
  - [ ] T14.1b `POST /likes` with optional comment: validated shared schema, daily cap (`LIKES_DAILY_CAP`, default 15, UK day, invalid values stop the API starting), liking the same member twice changes nothing; tests.
  - [ ] T14.2 `GET /likes/incoming`, free.
  - [ ] T14.3 Mutual like creates a match; tests.
  - [ ] T14.4 Mobile likes screen.

## Phase 4 — From match to date

- [ ] **T15 Matches and 7-day window.** Depends on T14.
  - [ ] T15.1 Match states, `expires_at` and one extension as pure functions with tests.
  - [ ] T15.2 Expiry and reminder job (day 3 and day 6); planned dates never expire.
- [ ] **T16 Chat.** Depends on T15.
  - [ ] T16.1 `messages` table and paginated `GET /matches/{id}/messages`.
  - [ ] T16.2 WebSocket gateway: send, receive, read receipts.
  - [ ] T16.3 Mobile chat screen.
- [ ] **T17 Graceful close.** Depends on T16.
  - [ ] T17.1 `POST /matches/{id}/close` with polite pre-written messages.
  - [ ] T17.2 Mobile close flow; receiver sees the message.
- [ ] **T18 Plan-a-date.** Depends on T16.
  - [ ] T18.1 Seeded Leeds venue list and venue suggestion function.
  - [ ] T18.2 Date plan API: propose and accept; `.ics` for both.
  - [ ] T18.3 Plan-a-date prompt after 5 messages each.
  - [ ] T18.4 Mobile date planner, 3 taps maximum.

## Phase 5 — Safety

- [ ] **T19 Block and report.** Depends on T16.
  - [ ] T19.1 `blocks` table and `POST /blocks`; blocks enforced in every query, including the daily batch builder (`DailyBatchService.buildAll` passes an empty block set until then; see its `ponytail:` comment) and `GET /matches/daily`.
  - [ ] T19.2 `reports` table and `POST /reports` (in-app and offline incidents); reporter stops seeing the user at once.
  - [ ] T19.3 Mobile block and report screens.
- [ ] **T20 Scam and abuse shield.** Depends on T16.
  - [ ] T20.1 Scam rules in `packages/shared` (money, crypto, gift cards, bank details, moving to WhatsApp or Telegram); tests.
  - [ ] T20.2 Abusive-language nudge rules; tests.
  - [ ] T20.3 Flags stored on messages; receiver warning in the mobile chat.
- [ ] **T21 Safety centre.** Depends on T18.
  - [ ] T21.1 Share a date plan with a friend through an expiring link.
  - [ ] T21.2 Check-in reminder during the date.
  - [ ] T21.3 Mobile safety centre screen with UK support services.
- [ ] **T22 Moderation console.** Depends on T19, T07.
  - [ ] T22.1 Admin staff login (mock) and layout.
  - [ ] T22.2 Report queue.
  - [ ] T22.3 Verification review queue.
  - [ ] T22.4 Photo review, ban and suspend, with `moderation_actions` audit log.

## Phase 6 — Privacy and quality

- [ ] **T23 Data export and deletion.** Depends on T19.
  - [ ] T23.1 `GET /me/export`.
  - [ ] T23.2 `DELETE /me` and 30-day message erasure job; reports retained.
- [ ] **T24 Post-date feedback and metrics events.** Depends on T18.
  - [ ] T24.1 Two-question post-date feedback API and mobile screen.
  - [ ] T24.2 Analytics interface and mock emitting the events in `docs/spec.md` §10.
- [ ] **T25 Accessibility and performance pass.** Depends on T18.
  - [ ] T25.1 Screen-reader labels and dynamic type audit; fix issues found.
  - [ ] T25.2 Cold-start check; fix issues found.
- [ ] **T26 End-to-end happy path test.** Depends on T18–T21.
  - [ ] T26.1 API-level test: two seeded users sign up, verify, match, chat, plan a date, close.
  - [ ] T26.2 Mobile flow test for the same path.

## Phase 7 — P1 features (after beta-critical work)

- [ ] **T27 Events and tickets.** Depends on T26.
  - [ ] T27.1 `events` and `tickets` tables; events list API.
  - [ ] T27.2 Verified-only booking with Stripe test mode behind an interface.
  - [ ] T27.3 Post-event 48-hour matching.
  - [ ] T27.4 Mobile events screens.
- [ ] **T28 Double-date mode.** Depends on T27.
  - [ ] T28.1 Pair a friend and pair-to-pair matching API.
  - [ ] T28.2 Mobile double-date screens.
- [ ] **T29 Reliability badge.** Depends on T17.
  - [ ] T29.1 30-day reply/close rate function; never purchasable.
  - [ ] T29.2 Badge on profile cards.
- [ ] **T30 Plus subscription.** Depends on T26.
  - [ ] T30.1 RevenueCat sandbox interface and mock.
  - [ ] T30.2 Plus convenience features (filters, incognito, rematch) behind the subscription flag.

## Owner-only tasks (Claude does not do these)

- Choose verification vendor and sign contracts.
- Apple and Google developer accounts; app store submission.
- ICO registration, DPIA sign-off, Online Safety Act risk assessments, legal review.
- Choose the working name.
