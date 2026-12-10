# Decisions log

Newest first. Each entry: date, decision, reason. Claude adds entries in the same PR as the change.

## 2026-12-10 — Project set-up

- **Stack:** pnpm monorepo, TypeScript strict; Expo (mobile), NestJS (API), Next.js (admin), zod (shared schemas), Drizzle + Postgres/PostGIS, Vitest/Jest, GitHub Actions. Reason: mainstream, well-documented tools that map one-to-one onto the spec's features and are practical for an AI-assisted build.
- **Vendors behind interfaces with mocks** until Sarthak picks a vendor. Reason: no keys or contracts yet; keeps tests offline.
- **Working method:** scheduled Claude runs every 4 hours open one small PR per backlog item on `claude/` branches; Sarthak reviews and merges; at most 2 open build PRs at a time. Reason: keeps quality and security under human review.
- **Launch city:** Leeds. Reason: see spec.
