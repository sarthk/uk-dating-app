# Product spec — UK dating app (working name to be chosen)

Source of truth for what we build. The full research document (market data, competitor gaps, sources, roadmap) is Sarthak's Claude Doc "UK Dating App — Market Gap Research & Product Documentation" (https://claude.ai/artifact/Duy8ofjy5LFrXZtVXvhSif). This file keeps the parts engineering needs. If the two disagree, ask Sarthak in the PR.

## Vision

The UK dating app that reliably gets real people to a real first date, safely. Verified-only, fair by default, date-first. Launch city: Leeds. Revenue from event tickets, venue partners and a convenience subscription — never from hiding people behind a paywall.

## Design principles (every feature must respect these)

1. **Real people only.** No profile is visible until its owner passes a live face check.
2. **Fair by default.** Likes, matches and who-liked-you are free. Paid features add convenience, never visibility over other members. Ranking never depends on payment.
3. **Fewer, better matches.** 6–10 a day, each with a plain-English reason.
4. **Date-first.** Every match has a clear path to a planned date; success is measured in dates, not time in app.
5. **Kind endings.** Closing a chat is one tap and sends a polite message.
6. **Safety around the date, not just the chat.** Share plan, check-in, offline incident reports.
7. **Humans talk; AI assists.** AI may help write profiles, suggest venues and detect scams. It never chats on a member's behalf. AI-generated photos are rejected.
8. **Designed to be left.** Track "met someone here" exits.

## Users

Core user: UK adult aged 24–38 who wants a relationship and is tired of the big apps. Every feature is checked against: would a woman feel safe and respected using this? Inclusive gender and orientation options with per-field visibility.

## MVP features (P0 = Leeds beta, P1 = within 8 weeks of launch)

| # | Feature | What it does | Acceptance criteria | Priority |
| --- | --- | --- | --- | --- |
| 1 | Onboarding and age check | Phone sign-up, 18+ check, profile set-up in under 5 minutes | Median completion under 5 min; no under-18 account can reach other profiles; all steps work with screen readers | P0 |
| 2 | Face check (liveness) | Short video selfie compared with profile photos | 100% of visible profiles verified; failed checks go to human review within 24 h; selfie video deleted after the check | P0 |
| 3 | Profile | 3–6 photos, 3 prompts, relationship goal, basics, interests, availability | Relationship goal required and shown on the card; AI-generated photos rejected | P0 |
| 4 | Daily curated matches | 6–10 profiles a day, each with a one-line reason | Every card shows a reason; no daily set is ranked by payment status | P0 |
| 5 | Free likes and who-likes-you | See everyone who liked you, free | No paywall on viewing people or likes; 15 likes a day cap | P0 |
| 6 | Chat with plan-a-date | Messaging plus date planner: shared availability, two suggested venues, one-tap invite | A date can be proposed in 3 taps; accepted dates create a calendar entry for both | P0 |
| 7 | 7-day match window | 7 days to plan a date, one extension; replaces 24-hour expiry | Reminders on day 3 and day 6; matches with a planned date never expire | P0 |
| 8 | Graceful close | One tap ends a chat with a polite pre-written message | Receiver sees a kind message, never a vanished match | P0 |
| 9 | Safety centre | Share date plan with a friend, check-in reminder, block, report (in-app and offline) | Report reaches a human queue within 1 h; reported user hidden from reporter instantly | P0 |
| 10 | Scam and abuse shield | Flags money, crypto, gift-card or quick-move-to-WhatsApp requests; nudges before abusive messages | Warning shown to receiver in real time; false-positive rate tracked weekly | P0 |
| 11 | Events and double dates | Hosted socials (12–30 people), activity nights, double-date mode | Tickets in app; verified members only; post-event matching for 48 h | P1 |
| 12 | Reliability badge | For members who reply or close chats kindly | Based on 30-day reply/close rate; never purchasable | P1 |

Out of scope for v1: video calls, voice notes, AI chat assistants, travel mode, web app for members, unlimited swiping.

## Core journey

1. Sign up with phone, confirm 18+.
2. 5-second face check; verified badge.
3. Profile with guided prompts (optional AI wording help).
4. Relationship goal, distance, age range, two dealbreakers.
5. Today's 6–10 matches, each with a reason.
6. Like with a comment; see who liked you free.
7. Match, chat, "plan a date" prompt after 5 messages each.
8. Pick a shared slot and one of two venues; both get a calendar entry.
9. Optional share-with-a-friend link; check-in reminder during the date.
10. After: private two-question feedback (Did you meet? Would you see them again?).

## UX rules

- One main action per screen; three taps to propose a date.
- Plain UK English; no dark patterns, panic timers or fake scarcity.
- Notifications batched into two member-chosen windows a day.
- Clear pricing; cancel in 2 taps.
- WCAG 2.2 AA, dynamic type, screen-reader labels on every control.
- Cold start under 2 s on a mid-range Android phone.
- One free undo of a pass per day.

## Compliance constraints engineering must honour (UK)

- **Online Safety Act (Ofcom):** highly effective age assurance (no under-18s); easy reporting and complaints; fast removal of illegal content; safer defaults for women and girls; reporting of off-app incidents; records of moderation actions (audit log).
- **UK GDPR (ICO):** sexual orientation and biometric data used for identification are special category data — explicit consent captured and stored with timestamp; encrypted storage; UK hosting; face-check videos deleted after verification; one-tap data export and account deletion; deleted accounts' messages erased within 30 days (reports retained).
- **Consumer and store rules:** clear subscription terms, easy cancellation; report, block and moderation present for app-store approval; 18+ rating.

## Architecture

- Mobile app (React Native + Expo) and moderation console (Next.js) talk only to the API.
- Backend in the UK (AWS London region / Supabase London): NestJS API (REST + WebSocket), matching worker, safety service (in the path of every message, photo and report), Postgres + PostGIS, private photo storage + CDN, Redis jobs and cache.
- Vendors behind interfaces: face check + 18+ (Yoti / Onfido / Persona — not chosen yet), payments (RevenueCat for Plus, Stripe for event tickets), SMS codes and push (APNs + FCM), analytics (PostHog EU, no sensitive fields).
- Separate dev, staging and production; production keys only in the host's secret store.

## Data model (15 tables)

| Table | Key fields | Notes |
| --- | --- | --- |
| users | id, phone_hash, dob, status (pending, verified, suspended), created_at | dob only for 18+ check and age display |
| profiles | user_id, display_name, bio, prompts (json), goal, gender, orientation, visibility settings, location (PostGIS point, rounded) | gender and orientation encrypted; location rounded to ~1 km |
| photos | id, user_id, url, order, moderation_status, ai_generated_score | rejected photos never served |
| verifications | user_id, method, vendor_ref, result, checked_at | no raw video stored |
| preferences | user_id, age_min, age_max, distance_km, goals, dealbreakers | |
| daily_batches | user_id, date, candidate_ids, reasons (json) | explainable and auditable |
| likes | from_id, to_id, comment, created_at | |
| matches | id, user_a, user_b, created_at, expires_at, state (open, date_planned, closed, expired) | 7-day window logic |
| messages | id, match_id, sender_id, body, risk_flags, created_at | risk_flags from the shield |
| date_plans | id, match_id, slot, venue_id, status, shared_with_friend | |
| events | id, venue, starts_at, capacity, price | verified members only |
| tickets | id, event_id, user_id, payment_ref | |
| reports | id, reporter_id, reported_id, category, context (in_app / offline), status, handled_by, created_at, handled_at | retained after account deletion |
| blocks | blocker_id, blocked_id | enforced in every query |
| subscriptions | user_id, product, store, status, renews_at | synced from RevenueCat webhooks |

Plus supporting tables as needed (e.g. venues, consents, audit_log, staff_users) — record each addition in `docs/decisions.md`.

## API outline (REST over HTTPS, JWT)

```text
POST   /auth/otp/request | /auth/otp/verify
POST   /verification/session      start face check
GET    /me  |  PATCH /me
POST   /photos
GET    /matches/daily             today's batch with reasons
POST   /likes  |  GET /likes/incoming
GET    /matches  |  POST /matches/{id}/close
GET    /matches/{id}/messages
WS     /realtime                  messages, typing, read receipts
POST   /matches/{id}/date-plans  |  POST /date-plans/{id}/share
POST   /reports  |  POST /blocks
GET    /events  |  POST /events/{id}/tickets
GET    /me/export  |  DELETE /me
```

## Success metrics (instrument from day one)

North star: first dates per 100 monthly active members. Also: match-to-date rate (7 days), time to first date, ghost rate, verified share (100%), report response time (<1 h), women's 30-day retention, gender balance, Leeds density, post-date rating, "met someone here" exits.
