# UK dating app (working name TBD)

A verified, fair, date-first dating app for the UK, launching in Leeds.

- Product spec: [`docs/spec.md`](docs/spec.md)
- What to build next: [`BACKLOG.md`](BACKLOG.md)
- Decisions: [`DECISIONS.md`](DECISIONS.md)
- Rules for Claude Code sessions: [`CLAUDE.md`](CLAUDE.md)

## How this repo is built

Scheduled Claude Code runs pick the next task from `BACKLOG.md`, build it with tests on a `claude/...` branch and open a pull request. The owner reviews and merges. Nothing reaches `main` without review.

To steer the work, edit `BACKLOG.md` (reorder, add or remove tasks) or comment on a pull request.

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
