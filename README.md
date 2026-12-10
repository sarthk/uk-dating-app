# UK dating app (working name to be chosen)

A verified-only, fair, date-first dating app for the UK, launching in Leeds.

- **What we're building:** [`docs/spec.md`](docs/spec.md)
- **What's next:** [`BACKLOG.md`](BACKLOG.md) — reorder it to steer the work
- **Decisions so far:** [`docs/decisions.md`](docs/decisions.md)
- **Rules for Claude:** [`CLAUDE.md`](CLAUDE.md)

## How this repo is built

A scheduled Claude Code task runs in the cloud every 4 hours. Each run fixes any open pull request that has failing checks or review comments, then takes the next backlog item and opens a small pull request on a `claude/` branch. Nothing reaches `main` until Sarthak reviews and merges it.

To steer the work: reorder or edit `BACKLOG.md`, comment on pull requests, or add answers under "Needs Sarthak".

## Getting started

Set-up instructions arrive with backlog item B01 (monorepo scaffold).
