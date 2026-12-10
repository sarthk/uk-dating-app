# UK dating app (working name TBD)

A verified, fair, date-first dating app for the UK, launching in Leeds.

- Product spec: [`docs/spec.md`](docs/spec.md)
- What to build next: [`BACKLOG.md`](BACKLOG.md)
- Decisions: [`DECISIONS.md`](DECISIONS.md)
- Rules for Claude Code sessions: [`CLAUDE.md`](CLAUDE.md)

## How this repo is built

Two scheduled Claude Code tasks run every 6 hours, three hours apart:

- **Builder** picks the next task from `BACKLOG.md`, builds it with tests on a `claude/...` branch and opens a pull request, or fixes the open one.
- **Reviewer** runs the checks, reviews the diff against the spec and rules, and either asks the builder for changes or comments `Reviewer: approved`. Risky changes get the `needs-owner` label instead.

The owner merges PRs marked `Reviewer: approved` and handles PRs labelled `needs-owner` and backlog tasks marked blocked. To steer the work, edit `BACKLOG.md` or comment on a pull request; owner comments always take priority.

## Getting started

Requires Node 22 (see `.nvmrc`) and pnpm 10 (`corepack enable` picks the pinned version).

```sh
pnpm install          # also builds packages/shared
cp .env.example .env  # placeholders only; every vendor is mocked
pnpm lint
pnpm typecheck
pnpm test
```

| Package         | Path              | Run locally                                                  |
| --------------- | ----------------- | ------------------------------------------------------------ |
| API (NestJS)    | `apps/api`        | `pnpm --filter @uk-dating-app/api start:dev` → `GET /health` |
| Admin (Next.js) | `apps/admin`      | `pnpm --filter @uk-dating-app/admin dev` → `GET /api/health` |
| Mobile (Expo)   | `apps/mobile`     | `pnpm --filter @uk-dating-app/mobile start`                  |
| Shared logic    | `packages/shared` | `pnpm --filter @uk-dating-app/shared dev` (rebuild on save)  |

## Local database

Postgres + PostGIS runs in Docker (`docker-compose.yml`, bound to localhost). Migrations are plain SQL in `apps/api/migrations`.

```sh
pnpm --filter @uk-dating-app/api db:up        # start the database
export DATABASE_URL=postgres://app:local-dev-only@localhost:5432/ukdating
pnpm --filter @uk-dating-app/api db:migrate   # apply migrations
pnpm --filter @uk-dating-app/api db:seed      # 50 fake Leeds users (development only)
pnpm --filter @uk-dating-app/api db:rollback  # undo the latest migration
```

The database tests run when `DATABASE_URL` is set (CI sets it) and are skipped otherwise.
