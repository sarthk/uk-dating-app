# Backlog

Work top to bottom. One task per pull request. Tick a task (`[x]`) in the same PR that completes it and add the PR link. Mark `[blocked: reason]` if stuck. The owner may reorder this list at any time; the order here wins.

## Phase 1 — Foundations

- [x] **T01 Monorepo scaffold.** pnpm workspaces with `apps/mobile` (Expo, TypeScript), `apps/api` (NestJS), `apps/admin` (Next.js), `packages/shared`. ESLint, Prettier, TypeScript strict, `.env.example`, root scripts `lint`, `typecheck`, `test`. A health-check endpoint and one passing test per package. PR: https://github.com/sarthk/uk-dating-app/pull/2
- [x] **T02 CI.** GitHub Actions workflow running install, lint, typecheck and tests on every pull request. Depends on T01. PR: https://github.com/sarthk/uk-dating-app/pull/3
- [x] **T03 Local database.** Postgres + PostGIS via Docker Compose (and Supabase CLI config if simpler), migration tooling, first migration for `users`, `profiles`, `photos`, `verifications`, `preferences`. Seed script with 50 fake Leeds users. Depends on T01. PR: https://github.com/sarthk/uk-dating-app/pull/4
- [ ] **T04 Encryption and RLS.** Column encryption for gender, orientation and verification result; row-level security policies; tests that one user cannot read another's private fields. Depends on T03.

## Phase 2 — Getting in

- [ ] **T05 Phone OTP auth.** `POST /auth/otp` request and verify, JWT sessions, SMS provider interface with mock. Rate limiting. Depends on T03.
- [ ] **T06 18+ age check.** Date-of-birth gate in onboarding and API; under-18 accounts can never reach other profiles. Age-assurance vendor interface with mock. Depends on T05.
- [ ] **T07 Face check flow.** `POST /verification/session`, verification vendor interface with mock, user status pending → verified, human review queue for failures, visibility gated on verified status. Depends on T06.
- [ ] **T08 Mobile onboarding screens.** Phone, code, date of birth, face check (mock camera step), consent screens for special category data. Accessible. Depends on T05–T07.

## Phase 3 — Profiles and matching

- [ ] **T09 Profile API and screens.** Profile CRUD, prompts, relationship goal required, interests, availability, per-field visibility. Depends on T08.
- [ ] **T10 Photos.** Upload 3–6 photos, storage interface (local mock), moderation interface with mock (including AI-generated score), rejected photos never served. Depends on T09.
- [ ] **T11 Preferences.** Age range, distance, goals, two dealbreakers. Depends on T09.
- [ ] **T12 Matching rules (shared package).** Pure functions that build a daily set of 6–10 candidates with a plain-English reason each; respects preferences, blocks, verification, distance; never uses payment status. Thorough unit tests. Depends on T11.
- [ ] **T13 Daily batch job.** BullMQ job writing `daily_batches`; `GET /matches/daily`; mobile "Today" screen with reason on each card. Depends on T12.
- [ ] **T14 Likes and who-liked-you.** `POST /likes` with optional comment, daily cap (default 15, config), `GET /likes/incoming` free; mutual like creates a match. Depends on T13.

## Phase 4 — From match to date

- [ ] **T15 Matches and 7-day window.** Match states, `expires_at`, one extension, reminders on day 3 and day 6, planned dates never expire. Job + tests. Depends on T14.
- [ ] **T16 Chat.** WebSocket gateway, messages table, pagination, read receipts, mobile chat screen. Depends on T15.
- [ ] **T17 Graceful close.** `POST /matches/{id}/close` with polite pre-written messages; receiver sees the message. Depends on T16.
- [ ] **T18 Plan-a-date.** Prompt after 5 messages each, shared availability, two suggested venues (seeded Leeds venue list), one-tap invite, accept creates `.ics` for both, 3 taps max. Depends on T16.

## Phase 5 — Safety

- [ ] **T19 Block and report.** `POST /blocks`, `POST /reports` (in-app and offline incidents), instant hide for reporter, blocks enforced in every query. Depends on T16.
- [ ] **T20 Scam and abuse shield.** Rule engine in `packages/shared` flagging money, crypto, gift cards, bank details, moving to WhatsApp/Telegram, plus abusive language nudges; flags stored on messages; receiver warning in UI. Depends on T16.
- [ ] **T21 Safety centre.** Share date plan with a friend (expiring link), check-in reminder during the date, signposting to UK support services. Depends on T18.
- [ ] **T22 Moderation console.** Next.js admin: staff login, report queue, verification review queue, photo review, ban/suspend with audit log (`moderation_actions`). Depends on T19, T07.

## Phase 6 — Privacy and quality

- [ ] **T23 Data export and deletion.** `GET /me/export`, `DELETE /me`, 30-day message erasure job, reports retained. Depends on T19.
- [ ] **T24 Post-date feedback and metrics events.** Two-question feedback; analytics interface with mock emitting the success-metric events in `docs/spec.md` §10. Depends on T18.
- [ ] **T25 Accessibility and performance pass.** Screen-reader labels audit, dynamic type, cold-start check; fix issues found. Depends on T18.
- [ ] **T26 End-to-end happy path test.** Two seeded users: sign up, verify, match, chat, plan a date, close. Depends on T18–T21.

## Phase 7 — P1 features (after beta-critical work)

- [ ] **T27 Events and tickets.** Events list, verified-only booking, Stripe test mode behind interface, post-event 48 h matching. Depends on T26.
- [ ] **T28 Double-date mode.** Depends on T27.
- [ ] **T29 Reliability badge.** 30-day reply/close rate; never purchasable. Depends on T17.
- [ ] **T30 Plus subscription.** RevenueCat sandbox behind interface; convenience features only (filters, incognito, rematch). Depends on T26.

## Owner-only tasks (Claude does not do these)

- Choose verification vendor and sign contracts.
- Apple and Google developer accounts; app store submission.
- ICO registration, DPIA sign-off, Online Safety Act risk assessments, legal review.
- Choose the working name.
