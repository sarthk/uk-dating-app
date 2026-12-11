# Decisions log

Newest first. Each entry: date, decision, reason, who decided (owner or Claude). Claude adds technical decisions; product decisions need the owner.

## 2026-12-10 — Under-18 retries and where age assurance happens, #23 (Decided by Claude; owner may override)

- **Question 1: should an under-18 answer lock the number out?** Options: (a) nothing remembered, so a refused child can retry at once; (b) a short lockout of a day or so; (c) a long lockout; (d) a permanent block. **Chose (c): 30 days** (`UNDER_18_LOCKOUT_DAYS`, whole days, at least 1). A day is trivially waited out, and a permanent block would punish an adult who mistyped. Only the keyed phone hash and the end time are kept in `under_age_lockouts` (no date of birth, no member row; members have no access), so the T06.2b rule "nothing is stored" now reads "no member row or date of birth is stored". A locked number gets one fixed 403 whatever date is tried and the answer does not say why. "Could not confirm" does not lock anyone out. The marker is deleted when the number later signs up. Limits: a child can use another phone number (the face check below is the real defence), and an adult who mistyped is locked out for 30 days; a support route for that comes with the moderation console.
- **Question 2: where does real age assurance happen?** Options: (a) a separate vendor step at sign-up; (b) fold it into the T07 face check, using the vendor's age estimate from the selfie. **Chose (b).** A second vendor and a second user step would cost more and add friction for no extra assurance, and nobody can see other profiles until the face check passes (T07.3). The vendor can now report `under_age` as well as `passed` and `failed`; `passed` means a live person who matches the photos and is estimated to be 18 or over. An `under_age` result suspends a pending member (never verified, locked out of member routes) and queues a review, so a person looks before anything is reversed. Like all results it is stored encrypted and recorded once.
- **What stays as it was:** `AgeAssuranceProvider.assess(dateOfBirth)` is now documented as a self-declaration gate, so its interface is not reshaped. Production still refuses to start without one (stricter); the owner can relax that if the face check alone is judged enough. **Owner:** choosing the real vendor and signing off the age-assurance approach for the Online Safety Act risk assessment are still yours.

## 2026-12-10 — T05.4 OTP rate limiting (Claude)

- **Per number: 3 codes per 10 minutes**, counted in a new `otp_request_limits` table (phone hash, window start, count) with one atomic upsert, so the limit holds across API instances and parallel requests cannot exceed it. Fixed window; a refused request stores and sends nothing, and the last code stays usable. The 429 answer is identical for members and strangers.
- **Per client address: 60 requests per 10 minutes** across `/auth/otp`, `/auth/verify` and `/auth/signup` (`AUTH_IP_LIMIT`, `AUTH_IP_WINDOW_SECONDS`; invalid values stop the API starting). In memory and per instance, so it is only a backstop against floods; the per-number and wrong-guess limits are the ones that hold everywhere. The default is generous because phones on one mobile network can share an address. Forged `X-Forwarded-For` headers are ignored. **Owner decision when hosting:** behind a load balancer the API needs Express "trust proxy" set to the right hop count, otherwise every member looks like the same address.
- Rows in `otp_request_limits` are never deleted yet (one small row per number that ever asked). A clean-up job for old rows can come with the job runner in T13.

## 2026-12-10 — One session-token module, #15 (Claude)

Kept `SessionTokens` (`SESSION_JWT_KEY`, member and sign-up scopes) because the plan is no `users` row until the date of birth is checked in T06, so a new number needs a sign-up-only token. Removed `SessionTokenService`, its spec and `JWT_SECRET`, and merged the duplicated T05 steps into one list (T05.3a to T05.3d). Suspended members are still stopped by the auth guard checking status, not by the token.

## 2026-12-10 — Fix for broken `verifyCode` merge, #14 (Claude)

- PRs #10 and #11 both added `OtpService.verifyCode` and both merged, leaving two bodies in one file. Kept one: it returns `VerifyOtpResult` (`{ verified: true; phoneHash }` or `{ verified: false }`) because the sign-in step needs the phone hash, counts the attempt and closes the code on the last attempt in one statement, and compares the stored code hash in constant time. The two OTP e2e suites are now one (`test/otp.e2e-spec.ts`).

## 2026-12-10 — T04 encryption and row-level security (Claude)

- **Encryption.** Gender, orientation and verification result are encrypted with AES-256-GCM before they reach the database (`src/crypto/field-encryption.ts`, written and read only through `src/database/special-category.ts`). Each value is bound to its row and column, so ciphertext copied to another member's row fails to decrypt. A version byte allows key rotation, and keys come from a `FieldKeyProvider` so a KMS can replace the env var later.
- **Dev key.** `.env.example` holds a public, local-development-only `FIELD_ENCRYPTION_KEY` (as the backlog asked). The API refuses it when `NODE_ENV=production`; real environments generate their own with `openssl rand -base64 32`.
- **`profile_private` table.** Gender and orientation moved out of `profiles` into their own table because row-level security works on rows, not columns. Later tasks can now let verified members see each other's profile rows without any risk of exposing special category data. This differs from the spec §8 table, which lists them under `profiles`; the data and meaning are unchanged.
- **How RLS is used.** User-scoped queries run through `withUser(pool, userId, work)`: a transaction that does `SET LOCAL ROLE app_user` and sets the member's id, so nothing leaks between users of a pooled connection. Policies are owner-only on `users`, `profiles`, `profile_private`, `preferences`, `photos` and `verifications`. With no member set, no rows match. **Every endpoint that acts for a member must use `withUser`.**
- **Trusted server code bypasses RLS.** Migrations, the seed and system jobs (for example writing a verification result) use the connection role, which is not subject to the policies, so they keep working. Because of that, row-level security here is a second line of defence behind the API's own checks, not a replacement.
- **Column grants.** Members cannot set their own `users.status`, `dob` or `phone_hash`, cannot write verification results (so nobody can verify themselves), cannot set a photo's `moderation_status` or `ai_generated_score`, and cannot change a photo's `url` after adding it (otherwise an approved photo could be swapped for an unmoderated one).
- **Other members see nothing yet.** Other people's profiles and photos are invisible by default. T07 (verified-only visibility) and T19 (blocks) add the policies that open them up.
- **The `app_user` role is cluster-wide.** The migration creates it if missing (needs CREATEROLE) and the down migration leaves it in place. Database tests therefore run one file at a time.
- **Still to do for UK GDPR:** explicit consent for each special category field is collected in T08 (consent screens); nothing is stored until that exists.

## 2026-12-10 — T03 local database (Claude)

- **Migrations are plain SQL** run by `node-pg-migrate` (`apps/api/migrations`, `-- Up Migration` / `-- Down Migration`). No ORM yet; the API will use `pg` directly. Supabase CLI config skipped: Docker Compose is simpler and works the same in CI.
- **Local and CI database** is `postgis/postgis:16-3.5`. The Compose password is a throwaway for the local container, bound to `127.0.0.1`. CI gets the same image as a service container and sets `DATABASE_URL`, so the database tests always run there (they skip locally without it).
- **Special category columns are `bytea`** (`gender_encrypted`, `orientation_encrypted`, `result_encrypted`) and stay NULL until T04 adds encryption and row-level security. The seed deliberately leaves gender and orientation empty rather than storing plaintext.
- **Location rounding is enforced in the database** (two decimal places, about 1 km) as well as in `roundCoordinate` in `packages/shared`.
- **Column choices not fixed by the spec:** `photos.order` is `position` (reserved word, 1 to 6, so at most six photos); `verifications` can hold several attempts per user; `dealbreakers` is a text array limited to two. Relationship goal is free text for now with placeholder seed values (`long-term`, `short-term`, `friendship-first`, `not-sure`); **owner: the real list of goals is a product decision for T09.**
- **Seed data** is deterministic, uses Ofcom's reserved drama phone range, and refuses to run when `NODE_ENV=production`.

## 2026-12-10 — T02 CI (Claude)

- One GitHub Actions job (`.github/workflows/ci.yml`) on every pull request, on pushes to `main` and on manual dispatch: frozen-lockfile install, then `format:check`, `lint`, `typecheck`, `test`. A single job keeps Actions minutes and setup time low; split it only if it gets slow.
- Node version comes from `.nvmrc` and pnpm from `packageManager`, so CI and local runs use the same versions. Read-only token permissions; superseded runs on the same branch are cancelled.
- Adding `format:check` surfaced two merge artefacts on `main` (a missing blank line in `DECISIONS.md` and the README "How this repo is built" bullets landing under "Getting started"); both fixed in this PR with the owner's wording unchanged.

## 2026-12-10 — T01 monorepo scaffold (Claude)

- **Versions.** Expo SDK 58 (React Native 0.88, React 19.3), NestJS 12, Next.js 16, ESLint 10 (flat config), Prettier 3. These are the current stable majors; later tasks must not move them without a backlog task saying so.
- **TypeScript 6.0, not 7.** TypeScript 7 is out, but typescript-eslint and the Next.js lint config only support `<6.1`. Revisit when they add TS 7 support.
- **NestJS 12 is ESM-only**, so `apps/api` is an ES module (`"type": "module"`, NodeNext, `.js` import suffixes) and follows the official Nest 12 starter: Vitest + Supertest for tests.
- **Test runners.** Vitest for `packages/shared`, `apps/api` and `apps/admin`; Jest with `jest-expo` and React Native Testing Library for `apps/mobile` (the Expo preset is Jest-only).
- **`packages/shared` is compiled** with `tsc` to `dist/` and built automatically by its `prepare` script on `pnpm install`. This lets the compiled API, Metro and Next.js all consume it without extra transpile config. Use `pnpm --filter @uk-dating-app/shared dev` to rebuild on save.
- **One root ESLint config** for every package, with React Hooks rules for mobile and admin and Next.js rules for admin. `no-console` is an error so nothing logs personal data by accident; a proper logger comes with later tasks. `eslint-plugin-jsx-a11y` is left out because it does not support ESLint 10 yet; mobile tests query by accessibility role instead.
- **Health checks:** API `GET /health`, admin `GET /api/health`, both built from `buildHealthStatus` in `packages/shared`.
- `docs/` is excluded from Prettier so the owner's hand-written spec tables are left as written.

## 2026-12-11 — Smaller code and better app copy (owner)

- The builder follows a short "Keep code small" section in CLAUDE.md, adapted from Ponytail, to write less code without cutting validation, security, privacy, accessibility or tests. The reviewer stays thorough.
- User-facing text goes through a project `unslop` skill (`.claude/skills/unslop/`).
- Considered and not adopted for now: FreeLLMAPI and OmniRoute (scheduled cloud runs cannot route through them; would send code and data to many outside providers), Google's Elephant-Goldfish plugin (the builder/reviewer loop already works this way; the plugin is token-heavy), Agent Reach (research tool, not needed to build). Graphify to revisit once the codebase is larger.

## 2026-12-10 — Claude handles all issues (owner)

- Product decisions no longer wait for the owner: they get the `decision` label and the builder decides them by the rules in CLAUDE.md ("Decisions"), records them here as "Decided by Claude; owner may override", and builds them.
- `needs-owner` is kept only for owner-only matters: merging, rule changes, weaker CI or tests, real credentials, vendors or spending, product principles, and legal sign-off.

## 2026-12-10 — Continuous build and review loop (owner)

- Builder and reviewer hand work to each other without pause until the owner stops them. The builder no longer waits for merges: it starts the next task on top of unmerged ones (stacked PRs), up to five open `claude/` PRs. It keeps the stack pointed at `main` as the owner merges, oldest first.
- A blocked task no longer stops the builder: it is labelled `needs-owner` and the builder moves on to the next unblocked task.

## 2026-12-10 — Reviewer as QA tester (owner)

- Besides reviewing each PR, the reviewer audits everything merged into `main` like a manual tester (changes since the last audit, plus a full sweep at least daily) and files problems as `qa` / `qa-critical` issues.
- The builder fixes `qa-critical` issues before anything else and `qa` issues before starting a new task, in small fix PRs that close the issues.

## 2026-12-10 — Small steps and checkpoints (owner)

- Tasks from T03 on are split into steps of about 5–10 minutes. Each builder run does at most two steps and pushes after each, working on a draft PR that becomes ready for review when the task is done. A run cut off by usage limits loses at most one step.
- Builder and reviewer each run every 2 hours, alternating, around the clock.

## 2026-12-10 — Reviewer task and low usage (owner)

- Owner wants minimal involvement and low Claude usage. A separate scheduled reviewer task reviews builder PRs and marks them approved or requests changes; the builder fixes requested changes; the owner only merges approved PRs (Claude does not merge).
- Both tasks run every 6 hours, 3 hours apart, and stop at once when there is nothing to do.
- Risky PRs (rule changes, weakened tests/CI, real credentials or vendors, product decisions) are labelled `needs-owner` and wait for the owner.
- Before the Leeds beta, the owner-only tasks (security test, legal review) still apply.

## 2026-12-10 — Project set-up (owner)

- Build with scheduled Claude Code runs; owner reviews and merges every PR.
- Stack: pnpm monorepo, Expo mobile app, NestJS API, Next.js moderation console, Postgres + PostGIS, BullMQ.
- All vendors behind interfaces with mocks until the owner signs contracts.
- Launch city: Leeds. Working name not chosen yet.

## 2026-12-10 — OTP request limits (T05.4)

- Codes per phone number: at most 3 per 10 minutes and at most 10 per 24 hours (fixed windows, counted in `otp_request_limits`). The daily figure was the builder's choice after review; it caps texting a victim's phone at 10 a day and code guessing at 50 tries a day, and a genuine member rarely needs more. The owner can change `OTP_DAILY_REQUEST_LIMIT`.
- Per-address limiter counts IPv6 clients by /64 prefix; IPv4 (and IPv4-mapped IPv6) by full address.

## 2026-12-10 — Sign-up and 18+ check (T06)

- `POST /auth/signup` takes the sign-up token from `/auth/verify` and a date of birth (YYYY-MM-DD). The `users` row is created only when the age-assurance provider says adult and the shared 18+ rule agrees, so a faulty provider cannot store a child's date of birth. Under-18 and "could not confirm" both answer 403 and store nothing; a number that already has an account gets 409.
- The 18+ rule uses the UK calendar date (Europe/London); a 29 February birthday counts from 1 March.
- Member routes re-check the stored date of birth on every request (in the same query as the status check), so even an under-18 row that got in some other way cannot reach anything behind `MemberAuthGuard`.
- Only a mock age-assurance provider exists; the API refuses to start in production until the owner picks a vendor.
- `/auth/signup` shares the per-address sign-in rate limit with `/auth/otp` and `/auth/verify`.

## Ideas for the owner

Claude adds ideas here instead of building unrequested features.

- A Settings screen where members can withdraw or change their consent for gender, orientation and the face check (the API already records withdrawal; UK GDPR Art. 7(3) says withdrawing must be as easy as giving). Not in the backlog yet.
- **Defence in depth for row-level security (T04):** in hosted environments, connect the API as a non-superuser, non-owner role with `FORCE ROW LEVEL SECURITY` on the member tables, and give system jobs a separate role with its own policies. That way a missed `withUser` fails closed instead of bypassing the policies. Needs a decision about roles in the hosting set-up.

## 2026-12-10 — T07.1 face check session (Claude)

- `POST /verification/session` (member token) calls the verification vendor through `VerificationProvider` (mock only; production refuses to start without a real vendor) and records a `verifications` row with `method = 'face_check'`, the vendor's reference and no result yet. The vendor is sent only our opaque row id, nothing personal. If the vendor fails, nothing is stored and the member gets a fixed 503 message.
- 409 if already verified. At most 5 sessions per member per hour (429 with `Retry-After`), counted from the new `verifications.created_at` column, because each session is a paid vendor call. The count and insert are not one atomic step, so a burst of parallel requests could overshoot by a few; acceptable as a cost backstop.
- A session never changes `users.status`: only the result handling in T07.2 will do that.

## 2026-12-10 — T07.2a face check results (Claude)

- `VerificationService.recordResult(verificationId, 'passed' | 'failed')` stores the vendor's result (encrypted, bound to its row) once. Only a session with no result yet is changed, so a repeated or forged delivery cannot flip an earlier answer. A pass sets a `pending` member to `verified` (a suspended member stays suspended); a fail adds a row to the new `verification_reviews` table. All of it is one SQL statement, so a crash cannot leave a result without its follow-up.
- `verification_reviews` holds ids and a status (`open`, `approved`, `rejected`) only. Row-level security is on with no grant or policy for members, so only server code (and the T22 console) can read it.
- A failed member stays `pending`, so they stay invisible; they can start another session within the hourly cap while a human reviews the failure. What the reviewer's approval does is T22.3.

## 2026-12-10 — T07.2b and T07.3 vendor result and visibility gate (Claude)

- `POST /verification/result` is the vendor's delivery point. It is not a member route: it needs the `x-verification-secret` header, checked in constant time against `VERIFICATION_VENDOR_SECRET` (dev value in `.env.example` only, refused in production) before the body is read. Body is `{ reference, outcome: 'passed' | 'failed' }` and nothing else (strict schema, so no scores or images). It answers 204 for a new, repeated or unknown reference, so a vendor retry is harmless and references cannot be probed. A real vendor adapter will map its own signature scheme onto this in place of the mock.
- Visibility is enforced in the database, not in each endpoint: `app_can_see_member(owner)` (security definer, yes or no only) backs two new policies. Another member's profile is readable only if both viewer and owner are `verified`; another member's photo also needs `moderation_status = 'approved'`. A pending, suspended or signed-out viewer sees only their own rows, and a status change takes effect on the next query. `users`, `profile_private` and `verifications` stay owner-only.
- Blocks (T19) will add a further condition to the same function, so no endpoint can forget it.

## 2026-12-10 — Fix #31 expired sign-in records (Claude)

- `AuthRecordRetention.sweep()` deletes `otp_challenges` (expired or closed), `otp_request_limits` (daily window over) and `under_age_lockouts` (lockout ended) once they have been useless for 24 hours. The 24-hour grace is only a safety margin for clock differences; deleting such a row changes no behaviour, because a missing row and an expired one are treated the same.
- It runs when the API starts and then hourly from a plain in-process timer (`AuthRecordRetentionScheduler`), not under test. Every instance runs it; the deletes are idempotent. When BullMQ is introduced for jobs (backlog), this can move onto a repeatable job without changing the sweep.
- Logs carry counts only, never hashes.

## 2026-12-11 — Fix #38 server-side special category consent (Claude)

- Consent is recorded by the API in `member_consents`: one row per member, kind (`gender`, `orientation`, `face_check`), wording version and time given; withdrawing sets `withdrawn_at` and keeps the row, so the history shows what was agreed and when (UK GDPR Art. 7(1)). No row means no consent; nothing is pre-set. Members can read only their own rows (row-level security); only the API writes them, from the id in the member token.
- `PUT /consents` takes an answer for every kind (`true` gives, `false` withdraws) plus the wording version the member saw. A stale wording version is refused with 409, and a consent given under older wording stops counting when `CONSENT_WORDING_VERSION` changes, so a change of wording means asking again. `GET /consents` returns what counts now.
- `POST /verification/session` answers 403 and calls no vendor unless a current face-check consent is on record, so other clients cannot skip the app's check.
- The consent screen now sends its choices to the API before the face check, and no longer promises a Settings screen. Withdrawal works through the API; the screen for it is under "Ideas for the owner".

## 2026-12-11 — Fix #39 returning members have no home screen (Claude)

Decided by Claude; owner may override.

- Options: (a) add a placeholder `/home` route; (b) send returning members to `/consent`, the start of the unfinished onboarding. Chose (b): the spec has no home screen yet, and `/consent` leads to the face check, which members must pass before anyone can see them. Members who have finished everything see the choices again and can confirm or change them, which keeps consent current.
- When the discovery screens are built, sign-in should check the member's face check result and send passed members there instead.
- The consent screen loads `GET /consents` first and starts each switch from what currently counts (all off for a new member), so continuing without changes never withdraws consent. If the load fails it shows an error and a retry, not all-off switches.

## 2026-12-11 — T09.3a per-field visibility for gender and orientation (Claude)

Decided by Claude; owner may override.

- Options: (a) on or off per field; (b) three levels: `only_me`, `matches`, `everyone`. Chose (b): spec §5 asks for per-field control, and showing something only after a match is what many members will want. `everyone` means any verified member who can see the profile.
- The default is `only_me` for both fields, the strictest setting (spec §6: special category data), so nothing is shown until the member chooses. The settings sit in the existing `profiles.visibility` column. `PATCH /me` merges the fields sent into the saved settings; `GET /me` always returns both.
- `canViewerSee(level, viewer)` in `packages/shared` is the one rule for who sees a field. Nothing shows gender or orientation to other members yet; the profile card and match screens (T13, T14) must use that rule when they do.

## 2026-12-11 — T09.3b self-described gender and orientation (Claude)

Decided by Claude; owner may override.

- `PATCH /me` takes `gender` and `orientation` as free text of up to 40 characters, in the member's own words (spec §5: self-description allowed). `null` or an empty string clears the field. They are encrypted in `profile_private` through `savePrivateField`, which writes one column so two edits arriving together cannot overwrite each other. They need a profile first, like any other field.
- Setting a value is refused with 403 unless that field has a current consent (UK GDPR Art. 9). Clearing never needs consent.
- Options for withdrawn consent: (a) keep the value but stop showing it; (b) delete it. Chose (b), the stricter one: `PUT /consents` with `false` for gender or orientation now deletes the stored value, so withdrawing is as easy as giving (Art. 7(3)). A consent that lapses only because the wording changed hides the value (`GET /me` returns `null`) but does not delete it, so a member who agrees again keeps what they wrote.
- `GET /me` returns these two values to the member only. No endpoint shows them to anyone else yet; when one does, it must apply `canViewerSee` and the member's `visibility` setting.

## 2026-12-11 — T11.1 preferences and dealbreakers (Claude)

Decided by Claude; owner may override.

- The spec asks for "two dealbreakers" but does not say what they are. Options: (a) free text; (b) filters on personal characteristics; (c) a short fixed list that matching can check from profile data. Chose (c): `no-shared-interests` and `no-shared-availability`. Nothing in the list touches a protected characteristic, and free text could not be matched fairly. Up to two can be chosen; none is allowed.
- `goals` are the goals the member is open to in a match; empty means any. Age range is 18–99 and distance 1–100 km (default 25), so no one can ask to see under-18s. `PUT /me/preferences` replaces the whole set so a half-saved state cannot exist.

## 2026-12-11 — T11 review fixes (Claude)

Decided by Claude; owner may override.

- **Miles on screen.** UK members think in miles, so the preferences screen asks for whole miles (1 to 62, the most that fits under the 100 km cap). The API and table still hold whole kilometres; the screen converts at the edge (1 mile = 1.609344 km, rounded). Saving again can move a stored distance by up to 1 km because of rounding.
- **`different-goal` dropped.** Options: (a) keep it and refuse a set that can never match; (b) drop it. Chose (b): choosing only your own goal under "What are you open to?" does the same job, and (a) needs the API to read the profile on every save. Two dealbreakers remain; the limit of two stays in the schema and the table.

## 2026-12-11 — T12 matching reasons and batch size (Claude)

Decided by Claude; owner may override.

- **Reason text.** Each card gets at most two short sentences, picked in this order: shared interests (up to two named), same relationship goal, shared free times (up to two), then distance in miles. Distance always applies, so no card is ever without a reason. Reasons use only public profile fields; gender, orientation and anything about payment are never inputs.
- **Batch size.** The spec says 6–10 a day. We cap at 10 and never pad with poor fits, so a member with few good candidates sees fewer than 6 rather than people who do not fit what they asked for.

## 2026-12-11 — Issue #50: who members want to meet (Claude)

Decided by Claude; owner may override.

- Options: (a) a structured "who I am" category plus "who I want to meet", applied both ways; (b) read it from the free-text gender and orientation boxes; (c) leave it out of v1. Chose (a). (b) cannot work on free text that can be hidden or withdrawn, and (c) would fill every batch with people the member does not want to meet (spec §2, principle 3).
- Two fields: `category` (man, woman or non-binary) and `wantToMeet` (one or more of the same three). A candidate is shown only when each side's `wantToMeet` includes the other's `category`. Free text from T09.3b stays for display only and never feeds matching.
- Both fields reveal orientation, so they are special category data: encrypted in `profile_private`, owner-only row-level security, never logged, never in a reason, never sent to another member. The shared matching code only ever sees them to filter.
- Consent: they sit under the existing `orientation` consent (they say the same thing); the consent wording is updated and its version bumped in the mobile step, so earlier consents stop counting. Withdrawing `orientation` deletes both new values as well as the free-text one.
- Stricter default: a member with no saved values, or who withdrew consent, is left out of matching both ways until they set them again. Nobody is guessed to be open to everyone. The sign-up flow asks for them.
- Order: shared rule first (F50.1), then storage (F50.2), then the API and mobile screen. Daily batches (T13) must not be built before F50.1 and F50.2 are merged.
