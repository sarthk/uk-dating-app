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
