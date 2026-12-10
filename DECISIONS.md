# Decisions log

Newest first. Each entry: date, decision, reason, who decided (owner or Claude). Claude adds technical decisions; product decisions need the owner.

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

## Ideas for the owner

Claude adds ideas here instead of building unrequested features.
