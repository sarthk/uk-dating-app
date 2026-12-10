# UK dating app (working name TBD)

A verified, fair, date-first dating app for the UK, launching in Leeds.

- Product spec: [`docs/spec.md`](docs/spec.md)
- What to build next: [`BACKLOG.md`](BACKLOG.md)
- Decisions: [`DECISIONS.md`](DECISIONS.md)
- Rules for Claude Code sessions: [`CLAUDE.md`](CLAUDE.md)

## How this repo is built

Scheduled Claude Code runs pick the next task from `BACKLOG.md`, build it with tests on a `claude/...` branch and open a pull request. The owner reviews and merges. Nothing reaches `main` without review.

To steer the work, edit `BACKLOG.md` (reorder, add or remove tasks) or comment on a pull request.
