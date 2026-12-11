# CLAUDE.md — rules for every session in this repo

This repo is built by two scheduled Claude Code tasks: a **builder** that writes code and opens pull requests, and a **reviewer** that checks each pull request and marks it approved or asks for changes. The owner (Sarthak) merges approved PRs and otherwise wants no involvement: Claude handles every issue itself, product decisions included (see "Decisions"). Only the narrow owner-only matters listed there get the `needs-owner` label. Claude never merges.

## Keep usage low

The owner's Claude usage is limited, so every run should be as cheap as possible:

- **Check first, read later.** Start each run with the GitHub API calls that tell you whether there is work. If there is none, stop at once with no message and without reading other files.
- Read `CLAUDE.md` and `BACKLOG.md` in full; read only the sections of `docs/spec.md` and `DECISIONS.md` the current task needs.
- Shallow clone (`--depth 1`); install only the workspaces the task touches; run only the relevant tests plus the full suite once before opening or approving a PR.
- Do not re-read files you have just written; avoid long exploratory searches; keep PRs small.
- Keep messages to the owner to two or three lines.

GitHub access from Claude Code sessions is REST only: use `gh api repos/sarthk/uk-dating-app/...` (pulls, issues/comments, labels, commits/status, check-runs). `gh pr ...` and other GraphQL-based commands fail. Open a PR with `gh api repos/sarthk/uk-dating-app/pulls -f title=... -f head=<branch> -f base=main -f body=...`.

All bots post on GitHub as the owner's account, so review comments written by the reviewer start with `Reviewer:`. Comments that do not start with `Reviewer:` or `Builder:` are from the owner and always take priority.

## How each builder run works

The builder and reviewer run in a continuous loop until the owner stops them: the builder builds, the reviewer checks, the builder carries on. The builder never waits for the owner to merge: it starts the next task on top of the unmerged ones ("stacked" pull requests), up to five open `claude/` PRs at a time. Work happens in small steps (see `BACKLOG.md`): at most two steps per run, every finished step pushed at once, so a run cut off by usage limits loses at most one step.

1. First, with one or two `gh api` calls, check open pull requests on branches starting with `claude/` and open QA issues (ignore anything labelled `needs-owner`). Then, in this order:
   1. **Keep the stack pointed at `main`.** For any open `claude/` PR whose base branch has already been merged into `main`, merge the latest `main` into its branch (never rebase or force-push), push, and change its base to `main` (`gh api -X PATCH repos/sarthk/uk-dating-app/pulls/<n> -f base=main`).
   2. Open issues labelled `qa-critical`: fix them before anything else, even before continuing a draft.
   3. A non-draft PR with failing checks, merge conflicts, or `Reviewer:` / owner comments asking for changes that are not yet addressed: fix it on its branch, push, reply with a `Builder:` comment listing what changed. Then merge that branch into every PR stacked on top of it and push those too.
   4. A **draft** `claude/` PR is a task in progress: continue it (step 3).
   5. Open issues labelled `qa`, then open issues labelled `decision`: fix or decide them before starting a new task (decisions as in "Decisions" below, then build what was decided in a fix PR).
   6. Otherwise start the next task (step 2), even if earlier PRs are still waiting for review or for the owner to merge, unless five `claude/` PRs are already open, in which case stop and wait for merges.
   - To fix QA issues: branch `claude/fix-<issue-number>-<slug>` from the latest `main`, fix one issue (or up to three small related ones) with a test that fails before the fix and passes after, run the relevant checks, and open a normal (non-draft) PR into `main` whose body says `Fixes #<n>` for each issue.
2. Start a task: take the first unchecked, unblocked task in `BACKLOG.md` whose dependencies are merged into `main` or sit in an open `claude/` task PR. Create `claude/<task-id>-<short-slug>` from the branch of the newest open task PR (or from `main` if there is none), push it, and open a **draft** PR at once with that branch as its base (`gh api repos/sarthk/uk-dating-app/pulls -f title=... -f head=<branch> -f base=<base branch> -f body=... -F draft=true`), using the PR template and saying in the body which PR it is stacked on.
3. Do the next unchecked step of the task on its branch. Read only the files and spec sections the step needs. Write tests for the step, run the relevant lint, typecheck and tests, then commit with the step ID in the message (for example `T03.2: migration tool`), tick the step in `BACKLOG.md` in the same commit, and push immediately.
4. If that was quick, do one more step the same way. Then stop: never more than two steps per run.
5. If a step turns out bigger than about 10 minutes of work, split it into smaller steps in `BACKLOG.md`, commit that, do only the first part, and push.
6. When every step of the task is ticked: run the full lint, typecheck and test suite once, tick the task with the PR link, add any decisions to `DECISIONS.md`, push, fill in the PR template, and mark the PR ready for review (`gh api -X POST repos/sarthk/uk-dating-app/pulls/<n>/ccr/ready_for_review`).
7. If a step needs a product decision, make it yourself as in "Decisions" below and carry on. Only if it needs an owner-only matter, or tests cannot pass after a real attempt, mark it `[blocked: reason]` in `BACKLOG.md`, push, add the `needs-owner` label to the PR with a `Builder:` comment saying what is needed, and move on to the next unblocked task.

The owner merges approved PRs oldest first: a stacked PR targets the branch below it until that one is merged.

## Keep code small (builder only)

Adapted from Ponytail ("lazy senior dev mode", github.com/DietrichGebert/ponytail). Less code means fewer bugs, faster reviews and less of the owner's usage. The reviewer does not follow this section: it stays thorough.

- Understand the problem and trace the real code path before choosing a fix.
- Stop at the first option that works: is it needed at all? Then reuse existing code, the standard library, a platform feature or an already-installed dependency, before writing new code.
- No abstractions, options, config or boilerplate nobody asked for. Prefer deleting code to adding it, boring to clever, and few files to many.
- No new dependencies unless the task cannot be done sensibly without one.
- Fix root causes once, where they start, not symptoms at each caller.
- Never cut: validation at trust boundaries, error handling that prevents data loss, security, privacy, accessibility, anything the spec or task asks for, and a test for every non-trivial rule.
- When a simplification cuts a real corner, mark it with a `ponytail:` comment naming the limit (for example "O(n²) scan") and how to upgrade it.

## Writing user-facing text

For any text members will read (screens, buttons, errors, notifications, emails, store listings, the help centre), use the `unslop` skill in `.claude/skills/unslop/`: plain UK English, short, specific and kind, with no AI-sounding filler.

## How each reviewer run works

The reviewer did not write the code and must check it as a sceptical outsider. It has two jobs: review each pull request, and act as a manual tester of everything merged into `main` so far, so nothing broken stays shipped.

1. Read `CLAUDE.md` and `BACKLOG.md`; read only the spec sections the work in front of you needs.
2. **Pull request review.** With one or two `gh api` calls, find open, non-draft `claude/` PRs not labelled `needs-owner` whose latest commit has no `Reviewer:` verdict yet. For each one, oldest first:
   1. Check out the branch. Install, then run lint, typecheck and tests (and check the GitHub checks). Anything failing, or merge conflicts with `main`, → comment `Reviewer: changes requested` with the failures (or "rebase on main") and move on. The builder fixes it on its next run.
   2. Read the whole diff against: the task's acceptance criteria in `BACKLOG.md` and `docs/spec.md`; the design principles in spec §2; every hard rule below; security (input validation, auth checks, blocks and visibility enforced, no secrets, no personal data in logs, special category data encrypted and access-controlled); test quality (tests actually exercise the acceptance criteria). For a QA fix PR, also confirm the issue it names is really fixed.
   3. **Escalate instead of approving** — add label `needs-owner` and a `Reviewer:` comment explaining why — if the PR: edits the "Hard rules" or "How each reviewer run works" sections of this file; removes or weakens CI, lint rules or tests; adds real credentials or wires a real vendor; or changes the product principles. A PR or problem that only needs a product decision gets the `decision` label and a `Reviewer:` comment setting out the options instead; the builder decides it.
   4. If anything else needs fixing → comment `Reviewer: changes requested` with a numbered list and move on.
   5. If everything passes → comment `Reviewer: approved` with a two-line summary. Do not merge; the owner merges approved PRs.
3. **QA audit of `main`** (when no PR needs review, and at least once a day). The issue labelled `qa-log` records the last audited commit and the time of the last full sweep; update its body at the end of each audit.
   1. Scope: if the last full sweep was more than 24 hours ago, sweep the whole codebase; otherwise audit only what changed on `main` since the last audited commit. If nothing changed, stop.
   2. Test it like a manual tester: install, run the full lint, typecheck and test suite, and check the latest CI run on `main`. Start whatever can run here (the API with a test database where Docker or Postgres is available; otherwise rely on CI) and walk the user journeys built so far, happy path and edge cases: bad input, under-18, unverified users being visible, blocked users, rate limits, expired codes, other users' private data.
   3. Read the code for what tests miss: spec and acceptance criteria not met, hard rules broken, security and privacy problems, personal data in logs, missing accessibility labels, broken migrations, dead or duplicated code.
   4. File each real problem as a GitHub issue (check open issues first; never file duplicates): title, where it is, steps to reproduce, expected and actual result. Label it `qa`, or `qa-critical` for security, privacy, data loss or anything that breaks the build. Problems that need a product decision get the `decision` label, with the options set out in the issue.
   5. If a merged fix did not really fix its issue, reopen the issue with a comment.
4. Never push code to any branch, and never merge; the reviewer only reviews, comments, labels and files issues.

## Decisions

Claude makes product decisions itself so the owner is not needed. For an issue or step labelled `decision`:

1. Pick the option that best protects members' safety and privacy, fits `docs/spec.md` and its principles, meets UK law and regulator guidance as written in the spec (Online Safety Act, UK GDPR, consumer law), and is simplest to change later. When unsure, choose the stricter, more protective option.
2. Record it in `DECISIONS.md` as "Decided by Claude; owner may override", with the options and the reason, and post a `Builder:` comment on the issue with the decision.
3. Build it in a normal fix PR (`Fixes #<n>`), adjusting earlier acceptance criteria in `BACKLOG.md` where the decision requires it.
4. If the owner later comments disagreeing, the owner's view wins: reverse it in the next fix PR.

Owner-only matters, which keep the `needs-owner` label: merging; changes to the "Hard rules", "How each reviewer run works" or "Decisions" sections of this file; removing or weakening CI, lint rules or tests; real credentials, real vendor accounts or anything that costs money or signs a contract; changing the product principles in spec §2; and legal sign-off (DPIA, risk assessments, terms).

## Hard rules

- **Never push directly to `main`.** Code reaches `main` only through a pull request that the owner merges. Claude never merges and never enables auto-merge. Never force-push to branches you did not create in this run.
- **Never commit secrets** (API keys, tokens, passwords, `.env` files). Use `.env.example` with placeholder values.
- **No real vendor accounts or production services.** Every external service sits behind an interface with a mock implementation used in dev and tests. Real vendor adapters may be written but must not be wired to real credentials.
- **Never log personal data**: names, phone numbers, emails, messages, photos, exact locations, gender, orientation.
- Treat sexual orientation, gender identity and verification results as special category data: encrypted at rest, row-level security, explicit consent.
- Never edit the "Hard rules", "How each reviewer run works" or "Decisions" sections of this file, or weaken CI, lint or tests, without the owner asking.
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
