# Decisions log

Newest first. Each entry: date, decision, reason, who decided (owner or Claude). Claude adds technical decisions; product decisions need the owner.

## 2026-12-10 — Hands-off merging (owner)

- Owner wants minimal involvement. A separate scheduled reviewer task reviews and squash-merges builder PRs that pass checks and review.
- Risky PRs (rule changes, weakened tests/CI, real credentials or vendors, product decisions) are labelled `needs-owner` and wait for the owner.
- Acceptable pre-launch because `main` is not deployed to real users. Before the Leeds beta, the owner-only tasks (security test, legal review) still apply.

## 2026-12-10 — Project set-up (owner)

- Build with scheduled Claude Code runs; owner reviews and merges every PR.
- Stack: pnpm monorepo, Expo mobile app, NestJS API, Next.js moderation console, Postgres + PostGIS, BullMQ.
- All vendors behind interfaces with mocks until the owner signs contracts.
- Launch city: Leeds. Working name not chosen yet.

## Ideas for the owner

Claude adds ideas here instead of building unrequested features.
