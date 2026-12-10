# CLAUDE.md — rules for every Claude session in this repo

This repo is a UK dating app: verified-only, fair pricing, date-first. The product owner is Sarthak (GitHub: sarthk). Claude builds it in scheduled cloud runs; Sarthak reviews and merges every pull request.

Read these before doing anything:

1. `docs/spec.md` — what we are building and why (source of truth).
2. `BACKLOG.md` — the ordered work list.
3. `docs/decisions.md` — decisions already made. Do not re-open them without a reason written in the PR.

## Hard rules (never break these)

- **Never push to `main`. Never merge, close or approve a pull request.** Work only on branches named `claude/<backlog-id>-<short-slug>`.
- **One backlog item per pull request.** Keep PRs small enough to review on a phone (aim for under ~600 changed lines excluding lockfiles and generated files). Split an item into parts (`B05a`, `B05b`) if needed.
- **No real secrets, keys or personal data** anywhere in the repo, tests, logs or PR text. Use `.env.example` with placeholder values only. Never sign up for a service, create an account, or request API keys.
- **Every external vendor sits behind an interface with a mock implementation** (verification, SMS, payments, photo moderation, storage, push, email). Real vendor adapters are only added when Sarthak asks in a backlog item.
- **Never log personal data** (phone numbers, messages, location, orientation, photos). Log IDs only.
- **Special category data** (sexual orientation, gender identity, biometric results) is stored encrypted at column level and is never used in analytics or logs.
- **Ranking never depends on payment status.** No feature may hide people behind a paywall (see spec, "Fair by default").
- **Do not add features that are not in the backlog.** If you think something is missing, propose it (see "When the backlog runs out").
- **Do not contact anyone, open GitHub issues on other repos, or post anywhere outside this repo.**

## Stack (decided — see docs/decisions.md)

- Monorepo with **pnpm workspaces** and **TypeScript** everywhere (strict mode).
  - `apps/mobile` — React Native with **Expo** (Expo Router).
  - `apps/api` — **NestJS** REST API + WebSocket gateway.
  - `apps/admin` — **Next.js** moderation console (staff only).
  - `packages/shared` — shared types and **zod** schemas used by all apps.
- Database: **PostgreSQL + PostGIS**, migrations and queries with **Drizzle ORM**. Hosted on Supabase (London region) later; locally and in CI, plain Postgres + PostGIS.
- Tests: **Vitest** for packages and API unit tests; API integration tests against Postgres + PostGIS (GitHub Actions service container). Mobile: **Jest + React Native Testing Library**.
- Lint/format: ESLint + Prettier. CI: GitHub Actions running install, lint, typecheck and tests on every PR.

## How to work each run

1. Pull the latest `main`. Install dependencies.
2. Check open PRs from `claude/` branches first (see the scheduled-run prompt for the exact routine): fix failing checks and answer Sarthak's review comments before starting new work.
3. Pick the next item from `BACKLOG.md` (top of "Now", not already in an open PR, dependencies merged).
4. Plan briefly in the PR description, then implement with tests that cover the item's acceptance criteria.
5. Run `pnpm lint`, `pnpm typecheck` and `pnpm test` (once B01 exists). Do not open a PR with failing checks unless the PR description explains exactly why.
6. In the same PR: tick the item in `BACKLOG.md` (`- [x]` plus `(PR #n)` once known), and add any decision you made to `docs/decisions.md` (date, decision, reason).
7. Open the PR with: what it does, how it was tested, screenshots or sample API output if useful, and a **"Needs Sarthak"** section listing anything he must decide or do (or "Nothing").

## When you are blocked

If an item needs a decision, credentials, a paid account or anything only Sarthak can do: do not guess. Add it under "Needs Sarthak" in `BACKLOG.md` (in your next PR) or in the PR description, skip to the next independent item, and say so in the run summary.

## When the backlog runs out

Open one PR titled `Backlog: proposed next items` that only edits `BACKLOG.md`, adding up to 5 new items under "Proposed" with a one-line reason each, drawn from `docs/spec.md` (P1 features, compliance tasks, accessibility, performance, test gaps). Sarthak approves by merging.

## Code style

- Small modules that map to spec features: `auth`, `profiles`, `verification`, `matching`, `likes`, `matches`, `chat`, `dates`, `safety`, `events`, `admin`.
- Validate every API input with zod schemas from `packages/shared`.
- Every endpoint checks auth and blocks (a blocked user must never appear to the blocker anywhere).
- Accessibility on mobile: every touchable has an accessibility label; support dynamic type.
- UK English in all user-facing text. Plain, kind wording; no dark patterns or countdown pressure.
