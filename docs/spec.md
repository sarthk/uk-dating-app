# Product spec: UK dating app (working name TBD)

Source: "UK Dating App — Market Gap Research & Product Documentation" (9 Dec 2026).
This file is the engineering copy of that spec. If the two disagree, ask the owner and record the answer in `DECISIONS.md`.

## 1. Product in one paragraph

A date-first, verified-only, fair-pricing dating app for UK adults, launched in Leeds first. Every member passes a live face check before they can see anyone. Each day they get a small, explained set of matches. Seeing who likes you is free. Chats are designed to end in a planned coffee or walk within a week, with safety tools around the date itself. Small hosted events and double dates sit in the same app. Revenue comes from event tickets, venue partners and a convenience subscription, never from hiding people behind a paywall.

## 2. Design principles (non-negotiable)

1. **Real people only.** No profile is visible until its owner passes a live face check.
2. **Fair by default.** Likes, matches and who-liked-you are free. Paid features add convenience, never visibility over other members. Ranking must never use payment status.
3. **Fewer, better matches.** 6–10 profiles a day, each with a plain-English reason.
4. **Date-first.** Every match has a clear path to a planned date. Success = dates, not time in app.
5. **Kind endings.** Closing a chat is one tap and sends a polite message.
6. **Safety around the date, not just the chat.**
7. **Humans talk; AI assists.** AI may help write profiles, suggest venues and detect scams. It never chats on a member's behalf. AI-generated photos are rejected.
8. **Designed to be left.** Track "met someone here" exits.

## 3. MVP features

P0 = required for the Leeds beta. P1 = within 8 weeks of launch. Anything not listed is out of scope for v1.

| # | Feature | What it does | Acceptance criteria | Priority |
| --- | --- | --- | --- | --- |
| 1 | Onboarding and age check | Phone sign-up, 18+ check, profile set-up in under 5 minutes | No under-18 account can reach other profiles; all steps work with screen readers | P0 |
| 2 | Face check (liveness) | Short video selfie compared with profile photos via a vendor | Only verified users are visible; failed checks go to a human review queue; selfie video is never stored by us | P0 |
| 3 | Profile | 3–6 photos, 3 prompts, relationship goal, basics, interests, availability | Relationship goal required and shown on the card; photos pass moderation before being shown | P0 |
| 4 | Daily curated matches | 6–10 profiles a day, each with a one-line reason | Every card shows a reason; ranking never depends on payment | P0 |
| 5 | Free likes and who-liked-you | See everyone who liked you, free | No paywall on people or likes; daily like cap (default 15, configurable) | P0 |
| 6 | Chat with plan-a-date | Messaging plus date planner: shared availability, two suggested venues, one-tap invite | Date can be proposed in 3 taps; accepted date creates a calendar entry (.ics) for both | P0 |
| 7 | 7-day match window | 7 days to plan a date, one extension allowed | Reminders on day 3 and day 6; matches with a planned date never expire | P0 |
| 8 | Graceful close | One tap ends a chat with a polite pre-written message | Receiver sees the message, never a silently vanished match | P0 |
| 9 | Safety centre | Share date plan with a friend, check-in reminder, block, report (in-app and offline incidents) | Report lands in moderation queue immediately; reported user hidden from reporter instantly | P0 |
| 10 | Scam and abuse shield | Flags requests for money, crypto, gift cards, bank details or a quick move to WhatsApp/Telegram; nudges before sending abusive messages | Warning shown to receiver in real time; every flag stored with the rule that fired | P0 |
| 11 | Events and double dates | Small hosted socials (12–30 people), double-date mode | Only verified members can book; tickets via Stripe (test mode in dev); post-event matching for 48 h | P1 |
| 12 | Reliability badge | Badge for members who reply or close kindly | Based on 30-day reply/close rate; never purchasable | P1 |

Out of scope for v1: video calls, voice notes, AI chat assistants, travel mode, web app for members, unlimited swiping.

## 4. Core user journey

1. Sign up with phone number, confirm 18+.
2. Face check; get verified badge.
3. Build profile with guided prompts.
4. Set relationship goal, distance, age range, two dealbreakers.
5. Receive today's matches with reasons.
6. Like (optionally with a comment); see who liked you for free.
7. Match and chat; after 5 messages each, prompt "plan a date".
8. Pick a shared slot and one of two suggested venues.
9. Optional share-with-a-friend link; check-in reminder during the date.
10. After the date: private two-question feedback (Did you meet? See them again?).

## 5. UX rules

- One main action per screen.
- Propose a date from chat in at most 3 taps.
- No dark patterns, no panic countdowns, no fake scarcity.
- Notifications batched into two member-chosen windows a day.
- Prices shown before purchase; cancel in 2 taps.
- WCAG 2.2 AA: dynamic type, screen-reader labels on every control, alt text prompts.
- Gender and orientation: self-description allowed, per-field visibility control.
- Cold start under 2 s on a mid-range Android phone.
- UK English in all copy.

## 6. Safety, privacy and compliance requirements for engineering

- **Online Safety Act:** age assurance at sign-up; report and complaint flows; ability to remove content fast; audit log of moderation actions.
- **UK GDPR:** sexual orientation, gender identity details and biometric verification results are special category data. Encrypt these columns at rest, restrict access with row-level security, and collect explicit consent for each.
- Location stored rounded to about 1 km; never show exact distance under 1 mile.
- No raw selfie videos stored. Keep verification result and vendor reference only.
- One-tap data export (`GET /me/export`) and account deletion (`DELETE /me`); messages of deleted accounts erased within 30 days, reports retained.
- Never log personal data (names, phone numbers, messages, photos, locations) in application logs.
- All data hosted in the UK region in production.

## 7. Architecture

- **Monorepo** (pnpm workspaces): `apps/mobile` (React Native + Expo, TypeScript), `apps/api` (NestJS, REST + WebSocket), `apps/admin` (Next.js moderation console), `packages/shared` (types, validation schemas, matching rules).
- **Database:** Postgres + PostGIS (Supabase in hosted envs; local Postgres via Docker or Supabase CLI for dev/test). Migrations checked in.
- **Jobs:** Redis-backed queue (BullMQ) for daily batches, expiry, reminders.
- **Vendors behind interfaces with mock implementations:** verification (Yoti/Onfido/Persona — not chosen yet), SMS OTP, push (Expo/APNs/FCM), photo moderation, payments (Stripe for tickets, RevenueCat for Plus), analytics (PostHog EU).

## 8. Data model

| Table | Key fields | Notes |
| --- | --- | --- |
| users | id, phone_hash, dob, status (pending, verified, suspended), created_at | dob only for 18+ check and age display |
| profiles | user_id, display_name, bio, prompts (json), goal, gender, orientation, visibility, location (PostGIS point, rounded) | gender/orientation encrypted |
| photos | id, user_id, url, order, moderation_status, ai_generated_score | rejected photos never served |
| verifications | user_id, method, vendor_ref, result, checked_at | no raw video |
| preferences | user_id, age_min, age_max, distance_km, goals, dealbreakers | |
| daily_batches | user_id, date, candidate_ids, reasons (json) | explainable and auditable |
| likes | from_id, to_id, comment, created_at | |
| matches | id, user_a, user_b, created_at, expires_at, state (open, date_planned, closed, expired), extended | |
| messages | id, match_id, sender_id, body, risk_flags, created_at | |
| date_plans | id, match_id, slot, venue_id, status, shared_with_friend | |
| events / tickets | event_id, venue, capacity, price; ticket user_id, payment_ref | verified only |
| reports | id, reporter_id, reported_id, category, context (in_app, offline), status, handled_by | retained after deletion |
| blocks | blocker_id, blocked_id | enforced in every query |
| subscriptions | user_id, product, store, status, renews_at | from RevenueCat webhooks |
| moderation_actions | id, actor_id, target, action, reason, created_at | audit log |

## 9. API outline (REST over HTTPS, JWT auth)

```text
POST   /auth/otp                         request and verify phone code
POST   /verification/session             start face check with vendor
GET    /me | PATCH /me                   own profile and settings
POST   /photos                           upload; returns moderation status
GET    /matches/daily                    today's batch with reasons
POST   /likes                            like with optional comment
GET    /likes/incoming                   who liked you (free)
GET    /matches | POST /matches/{id}/close
GET    /matches/{id}/messages            paginated
WS     /realtime                         messages, typing, read receipts
POST   /matches/{id}/date-plans          propose slot and venue
POST   /date-plans/{id}/share            share plan with a friend
POST   /reports | POST /blocks
GET    /events | POST /events/{id}/tickets
GET    /me/export | DELETE /me
```

## 10. Success metrics (instrument from day one)

North star: first dates per 100 monthly active members. Also: match-to-date rate, time to first date, ghost rate, verified share, report response time, women's 30-day retention, gender balance, local density, post-date rating, happy exits.
