# Backlog

Ordered work list. Claude takes the first unticked item in **Now** that is not already in an open PR (PR titles start with the item ID) and whose dependencies are merged. Sarthak reorders this file whenever priorities change; that is how the direction is steered.

Each item: ID, title, dependencies, acceptance criteria. Spec references point to `docs/spec.md`.

## Now

- [ ] **B01 Monorepo scaffold and CI** — deps: none
  - pnpm workspaces with `apps/mobile` (Expo, TypeScript, Expo Router), `apps/api` (NestJS), `apps/admin` (Next.js), `packages/shared` (zod + types).
  - Root scripts: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm dev`.
  - GitHub Actions workflow running install, lint, typecheck, test on every PR, with a Postgres + PostGIS service container.
  - `.env.example` with placeholders only; `.gitignore` covers env files.
  - README "Getting started" updated.
- [ ] **B02 Database schema and migrations** — deps: B01
  - Drizzle schema + SQL migrations for the 15 tables in spec §Data model; PostGIS extension; indexes on location and foreign keys.
  - Column-level encryption helper for special category fields (gender, orientation, verification result), key from env.
  - Seed script creating 50 fake Leeds users with photos as placeholder URLs (clearly fake data).
  - Tests: migrations run clean on an empty database; seed runs; encryption round-trips.
- [ ] **B03 Auth: phone OTP + JWT** — deps: B02
  - `SmsProvider` interface with a mock that logs the code to the dev console only (never in production mode).
  - `POST /auth/otp/request`, `POST /auth/otp/verify` issuing access + refresh JWTs; rate limits per phone and per IP.
  - Phone numbers stored hashed; 18+ date-of-birth check at sign-up rejects under-18s.
  - Tests for happy path, wrong code, expired code, rate limit, under-18 rejection.
- [ ] **B04 Verification gate (mock face check)** — deps: B03
  - `VerificationProvider` interface (start session, receive result webhook) with a mock provider.
  - Users are `pending` until verified; pending users cannot see or be seen by anyone.
  - Failed checks create a human-review item for the admin console.
  - Tests prove an unverified user never appears in any listing endpoint.
- [ ] **B05 Profiles and photos API** — deps: B04
  - `GET/PATCH /me`, `POST /photos` (3–6 photos, ordered), prompts (3), relationship goal required, interests, availability.
  - `StorageProvider` and `ModerationProvider` interfaces with mocks; photos are `pending` until moderation passes; rejected photos never served.
  - Per-field visibility for gender and orientation.
- [ ] **B06 Preferences and daily match batch** — deps: B05
  - `preferences` endpoints (age range, distance, goals, dealbreakers).
  - Worker builds 6–10 candidates per user per day with a plain-English reason each; excludes blocked, unverified and already-seen users; never uses payment status.
  - `GET /matches/daily`. Tests for reasons, exclusions and that a paying user gets no ranking advantage.
- [ ] **B07 Likes, who-liked-you and matches** — deps: B06
  - `POST /likes` (optional comment on a photo/prompt), daily cap of 15, `GET /likes/incoming` free for everyone, mutual like creates a match with `expires_at` = +7 days.
- [ ] **B08 Chat over WebSocket** — deps: B07
  - Messages persisted, paginated history, typing indicator, read receipts; only the two matched users can read a chat; blocks end access immediately.
- [ ] **B09 7-day match window and reminders** — deps: B08
  - Jobs send reminders on day 3 and day 6; one extension allowed; matches with a planned date never expire. Notification sending behind a `PushProvider` mock.
- [ ] **B10 Graceful close** — deps: B08
  - `POST /matches/{id}/close` sends a kind pre-written message and closes the chat for both; never a silent disappearance.
- [ ] **B11 Date planner** — deps: B08
  - Propose a date in 3 calls max: shared availability slots, two venue suggestions (seeded Leeds venues list), invite; accept creates an `.ics` calendar file for both.
- [ ] **B12 Safety: report, block, share-plan, check-in** — deps: B08
  - Report (in-app and offline incident), block (instant hide both ways), share-date-plan link for a friend (expiring, no login needed), check-in reminder during a date.
  - Reports land in a queue with timestamps so the 1-hour target can be measured.
- [ ] **B13 Scam and abuse shield** — deps: B08
  - Rules engine flagging messages that ask for money, crypto, gift cards, bank details, or an early move to WhatsApp/Telegram; warning shown to the receiver; nudge to sender before abusive text. Flags stored in `messages.risk_flags`. Weekly false-positive count query.
- [ ] **B14 Moderation console (admin)** — deps: B12
  - Staff login (separate from members), queues for reports and failed verifications, actions: dismiss, warn, suspend, ban; every action audited.
- [ ] **B15 Data export and account deletion** — deps: B05
  - `GET /me/export` (JSON), `DELETE /me` with 30-day message erasure job; reports retained.
- [ ] **B16 Mobile app: onboarding to first match** — deps: B07
  - Screens: welcome, phone sign-in, DOB, face check (mock), profile builder, preferences, daily matches with reasons, who-liked-you. Accessible labels, dynamic type, UK English.
- [ ] **B17 Mobile app: chat, date planner, safety** — deps: B16, B11, B12
  - Chat screen with "Plan a date" prompt after 5 messages each, date planner flow, graceful close, report/block, share plan, check-in.

## Later (P1 — after the beta core works)

- [ ] **B20 Events and tickets** — Stripe in test mode behind `PaymentsProvider`; verified members only; post-event 48-hour matching.
- [ ] **B21 Double-date mode**
- [ ] **B22 Reliability badge** — reply/close rate over 30 days; never purchasable.
- [ ] **B23 Plus subscription** — RevenueCat behind `PaymentsProvider` mock; convenience features only.
- [ ] **B24 Accessibility audit pass** — WCAG 2.2 AA checklist across mobile screens.

## Proposed

_(Claude adds proposals here in a backlog-only PR; Sarthak approves by merging.)_

## Needs Sarthak

- [ ] Choose a working name for the app (UK IPO, domain and store checks).
- [ ] Choose the face-check vendor (Yoti, Onfido or Persona) before real verification is built.
- [ ] Create Supabase (London) dev project and add secrets to GitHub only when a backlog item asks for it.
- [ ] Apple Developer and Google Play developer accounts (needed before any store build).
