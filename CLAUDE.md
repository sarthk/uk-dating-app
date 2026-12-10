# CLAUDE.md — rules for every session in this repo

This repo is built mostly by scheduled Claude Code runs. The owner (Sarthak) reviews and merges pull requests. Read this file, `docs/spec.md`, `BACKLOG.md` and `DECISIONS.md` at the start of every session.

## How each scheduled run works

1. Read the four files above.
2. Check open pull requests on branches starting with `claude/`.
   - If any has failing checks or unresolved review comments from the owner, fix that PR first and stop. Do not start a new task.
   - If 2 or more `claude/` PRs are open and waiting for review, do not start a new task. Instead, improve tests or docs on an open PR only if clearly useful, then stop.
3. Otherwise take the first unchecked, unblocked task in `BACKLOG.md` whose dependencies are merged into `main`.
4. Plan briefly, then implement it on a new branch `claude/<task-id>-<short-slug>` created from the latest `main`.
5. Write tests for the task's acceptance criteria. Run lint, typecheck and tests. All must pass.
6. Update `BACKLOG.md` (tick the task, note the PR) and add any decisions to `DECISIONS.md`, in the same branch.
7. Open a pull request into `main` using the PR template. One task per PR. Keep PRs under about 600 changed lines where possible; split larger tasks and add the remainder to the backlog.
8. If you cannot finish (missing info, blocked by an owner decision, tests cannot pass), mark the task `[blocked: reason]` in `BACKLOG.md`, open a draft PR or commit the note, and stop.

## Hard rules

- **Never push to `main`.** Never merge your own pull requests. Never force-push to branches you did not create in this run.
- **Never commit secrets** (API keys, tokens, passwords, `.env` files). Use `.env.example` with placeholder values.
- **No real vendor accounts or production services.** Every external service sits behind an interface with a mock implementation used in dev and tests. Real vendor adapters may be written but must not be wired to real credentials.
- **Never log personal data**: names, phone numbers, emails, messages, photos, exact locations, gender, orientation.
- Treat sexual orientation, gender identity and verification results as special category data: encrypted at rest, row-level security, explicit consent.
- Follow the design principles in `docs/spec.md` §2. If a task would break one (for example, ranking by payment), stop and mark it blocked.
- Do not add features that are not in the spec or backlog. Suggest them in `DECISIONS.md` under "Ideas for the owner" instead.
- Do not upgrade major versions of frameworks unless the task says so.
- UK English in all user-facing copy.

## Stack

- pnpm workspaces monorepo, Node LTS, TypeScript strict mode everywhere.
- `apps/mobile`: React Native + Expo (managed workflow), Expo Router, React Query.
- `apps/api`: NestJS, REST + WebSocket gateway, Zod or class-validator for input validation.
- `apps/admin`: Next.js moderation console.
- `packages/shared`: shared types, validation schemas, pure matching and safety-rule logic.
- Database: Postgres + PostGIS. Migrations in `apps/api/migrations` (or Supabase migrations), seed data with fake Leeds users only.
- Jobs: BullMQ on Redis.
- Tests: Vitest or Jest for unit, Supertest for API, React Native Testing Library for mobile. CI on GitHub Actions runs lint, typecheck and tests on every PR.

## Coding conventions

- Small, pure functions for business rules (matching, expiry, scam rules) in `packages/shared`, fully unit tested.
- Every API endpoint validates input and checks blocks and visibility.
- Accessibility labels on every interactive mobile component.
- Prefer clear names over comments; add a short comment only where a rule comes from the spec or a legal requirement.
