# CLAUDE.md — rules for every session in this repo

This repo is built by two scheduled Claude Code tasks: a **builder** that writes code and opens pull requests, and a **reviewer** that checks each pull request and merges it if it passes. The owner (Sarthak) wants minimal involvement: he steps in only for PRs labelled `needs-owner` and backlog tasks marked blocked. Read this file, `docs/spec.md`, `BACKLOG.md` and `DECISIONS.md` at the start of every session.

GitHub access from Claude Code sessions is REST only: use `gh api repos/sarthk/uk-dating-app/...` (pulls, issues/comments, labels, commits/status, check-runs). `gh pr ...` and other GraphQL-based commands fail. Open a PR with `gh api repos/sarthk/uk-dating-app/pulls -f title=... -f head=<branch> -f base=main -f body=...`.

All bots post on GitHub as the owner's account, so review comments written by the reviewer start with `Reviewer:`. Comments that do not start with `Reviewer:` or `Builder:` are from the owner and always take priority.

## How each builder run works

1. Read the four files above.
2. Check open pull requests on branches starting with `claude/` (ignore ones labelled `needs-owner`).
   - If one has failing checks, or `Reviewer:` / owner comments asking for changes that are not yet addressed, fix that PR on its branch, reply with a `Builder:` comment listing what changed, and stop. Do not start a new task.
   - If one is open and waiting for review, stop. Only one `claude/` PR is in flight at a time.
3. Otherwise take the first unchecked, unblocked task in `BACKLOG.md` whose dependencies are merged into `main`.
4. Plan briefly, then implement it on a new branch `claude/<task-id>-<short-slug>` created from the latest `main`.
5. Write tests for the task's acceptance criteria. Run lint, typecheck and tests. All must pass.
6. Update `BACKLOG.md` (tick the task, note the PR) and add any decisions to `DECISIONS.md`, in the same branch.
7. Open a pull request into `main` using the PR template. One task per PR. Keep PRs under about 600 changed lines where possible; split larger tasks and add the remainder to the backlog.
8. If you cannot finish (missing info, blocked by an owner decision, tests cannot pass), mark the task `[blocked: reason]` in `BACKLOG.md`, open a draft PR or commit the note, and stop.

## How each reviewer run works

The reviewer did not write the code and must review it as a sceptical outsider.

1. Read the four files above.
2. For each open, non-draft `claude/` PR not labelled `needs-owner`, oldest first:
   1. Check out the branch. Install, then run lint, typecheck and tests (and wait for GitHub checks if CI exists). Anything failing, or merge conflicts with `main`, → comment `Reviewer: changes requested` with the failures (or "rebase on main") and move on. The builder fixes it on its next run.
   2. Read the whole diff against: the task's acceptance criteria in `BACKLOG.md` and `docs/spec.md`; the design principles in spec §2; every hard rule below; security (input validation, auth checks, blocks and visibility enforced, no secrets, no personal data in logs, special category data encrypted and access-controlled); test quality (tests actually exercise the acceptance criteria).
   3. **Escalate instead of merging** — add label `needs-owner` and a `Reviewer:` comment explaining why — if the PR: edits the "Hard rules" or "How each reviewer run works" sections of this file; removes or weakens CI, lint rules or tests; adds real credentials or wires a real vendor; changes the product principles; or needs a product decision.
   4. If anything else needs fixing → comment `Reviewer: changes requested` with a numbered list and move on.
   5. If everything passes → comment `Reviewer: approved` with a two-line summary, then squash-merge with `gh api -X PUT repos/sarthk/uk-dating-app/pulls/<n>/merge -f merge_method=squash` and delete the branch with `gh api -X DELETE repos/sarthk/uk-dating-app/git/refs/heads/<branch>`.
3. Never push code to a PR branch or to `main`; the reviewer only comments, labels and merges.

## Hard rules

- **Never push directly to `main`.** Code reaches `main` only through a pull request merged by the reviewer step above (or by the owner). The builder never merges. Never force-push to branches you did not create in this run.
- **Never commit secrets** (API keys, tokens, passwords, `.env` files). Use `.env.example` with placeholder values.
- **No real vendor accounts or production services.** Every external service sits behind an interface with a mock implementation used in dev and tests. Real vendor adapters may be written but must not be wired to real credentials.
- **Never log personal data**: names, phone numbers, emails, messages, photos, exact locations, gender, orientation.
- Treat sexual orientation, gender identity and verification results as special category data: encrypted at rest, row-level security, explicit consent.
- Never edit the "Hard rules" or "How each reviewer run works" sections of this file, or weaken CI, lint or tests, without the owner asking.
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
