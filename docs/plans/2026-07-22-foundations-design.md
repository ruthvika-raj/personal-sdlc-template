# PRD: rATS Foundations Phase

**Date:** 2026-07-22
**Phase:** Foundations (Milestone 0)
**Status:** Design approved — ready for `/plan`

> This PRD is the **context-reset anchor** for the Foundations phase. If context is lost mid-build, re-read this to restore intent. Reference it at the top of `/plan` and `/build` sessions.

---

## Goal

Stand up the **base layer** of the rATS (HireQ) backend: a running, testable NestJS + TypeScript application in a monorepo, exposing a single `/health` endpoint, plus a `docker-compose.yml` that *defines* a Postgres database for future use. No product features. The point is a calm, fully-understood first win to build on — and to teach the builder how a real backend project is structured and run.

## Audience

- **Product end users (eventual):** SMB-to-enterprise HR teams and hiring agencies (B2B).
- **Builder (primary for this phase):** a CS major, new to coding, who wants to understand every concept and code snippet. **Explanation depth: explain everything** — introduce each new term the first time it appears.

## Scope

### IN scope (Foundations)
- Monorepo folder layout (`apps/backend` for NestJS; keep existing `rATS_system/` React mock; `docs/`).
- A running **NestJS + TypeScript** application that boots and listens.
- A `GET /health` endpoint returning a simple JSON status, **with an automated test** (TDD).
- A `docker-compose.yml` that **defines** a Postgres (with PgVector-capable image) service — *defined, not yet wired into the app*.
- A clear **README** documenting how to install, start, test, and stop everything.

### OUT of scope (deferred to their own future slices)
- ❌ Any product feature (accounts, jobs, candidates, pipelines, billing, calendar).
- ❌ Database schema/tables and the **ORM choice** (Prisma vs TypeORM) — next slice, deliberately.
- ❌ All 9 AI workflows, embeddings, PgVector usage, the recommender system.
- ❌ The other ~11 microservices (workers, AI gateway, notifications, etc.) — start with **one** app.
- ❌ Authentication/login, user roles, multi-tenancy, sharding.
- ❌ Redis, BullMQ/Kafka, OpenSearch, observability stack (Prometheus/Grafana/Tempo/Loki).
- ❌ Connecting the existing React mock to a real backend.
- ❌ Cloud deployment / CI/CD.

## Core Requirements

1. **Repo structure** — Monorepo, plain folders (no Nx/Turborepo yet). Backend lives in `apps/backend/`.
2. **Stack** — TypeScript + NestJS for the backend (one language across frontend + backend).
3. **Health endpoint** — `GET /health` → `{ "status": "ok" }` (or similar), covered by a passing test.
4. **Database definition** — `docker-compose.yml` declaring a Postgres service (image supporting PgVector), with credentials via env; **not** connected to the app this phase.
5. **Runbook** — README section: prerequisites (Node, Docker Desktop), install, run dev server, run tests, start/stop Postgres.
6. **TDD** — Follow RED→GREEN→REFACTOR: the `/health` test is written and watched to fail before the endpoint exists.

## Success Criteria ("done" looks like)

- [ ] `apps/backend/` contains a NestJS app that starts with a single dev command.
- [ ] Hitting `GET /health` in a browser or via `curl` returns the expected JSON.
- [ ] An automated test for `/health` exists and passes; full test suite is green.
- [ ] `docker-compose.yml` exists and `docker compose up` starts Postgres successfully (connectivity to the app is NOT required this phase).
- [ ] README lets a newcomer go from clone → running server + passing tests using only the documented steps.
- [ ] `PROJECT_HISTORY.md` updated with this session.

## Edge Cases & Failure Modes

- **Docker not installed** → README calls this out as the first prerequisite with the install link; `/build` verifies `docker --version` before relying on it.
- **Port already in use** (server or Postgres) → document the ports used and how to change them via env.
- **Node version mismatch** → pin/document a supported Node version; note it in README prerequisites.
- **Test can pass trivially** → ensure the `/health` test asserts real response shape/status, and that we watch it fail first (no false-green).
- **Scope creep** → any temptation to add a table, ORM, or feature is deferred; this PRD's OUT list is the guardrail.

## Next Step

Run `/plan` to break this PRD into small, TDD-ready tasks with exact file paths and a failing test for each.
