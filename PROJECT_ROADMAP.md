# Project Roadmap — rATS / HireQ

An enterprise B2B AI Applicant Tracking System, built in small vertical slices.
Design north star: `rATS_system/rATS_system.pdf` + `RecSys_Architecture.pdf`.

Legend: ✅ done · 🚧 in progress · ⬜ not started

---

## ✅ Phase 0 — Foundations
- [x] Monorepo (plain folders): `apps/backend`, existing `rATS_system/` React mock, `docs/`
- [x] NestJS + TypeScript backend scaffolded (`apps/backend`)
- [x] `GET /health` endpoint (built test-first)
- [x] Postgres defined via Docker Compose (`pgvector/pgvector:pg16`) — *defined, not yet connected*
- [x] Developer runbook (`docs/DEV_SETUP.md`)

## ✅ Phase 1 — Database & first entity
- [x] Chose the ORM: **Prisma**
- [x] Connected the NestJS app to Postgres (Prisma 7 + `@prisma/adapter-pg`)
- [x] First real table + migration: **Account** (`id`, `name`, `createdAt`)
- [x] Read/write end-to-end with tests: `POST /accounts`, `GET /accounts/:id`, `GET /accounts` (e2e vs real Postgres)

## ⬜ Phase 2 — Account management (per PDF) — next
- [ ] Input validation (class-validator + ValidationPipe)
- [ ] Account signup, activation email, verification flow
- [ ] Default user creation
- [ ] Update/Delete account (finish CRUD)

## ⬜ Later phases (from the design, sequenced later)
- [ ] User management & roles/permissions (RBAC)
- [ ] Subscription (SKUs/plans) & billing
- [ ] Jobs management + hiring pipelines
- [ ] Candidates, AI scoring & embeddings (PgVector)
- [ ] The 9 AI workflows + recommender system (retriever → ranker → business ranking)
- [ ] Calendar/meetings, data & job-portal connectors
- [ ] Additional microservices (workers, AI gateway, notifications, …)
- [ ] Wire the existing React frontend to the real backend
- [ ] Observability, multi-tenancy, sharding, deployment/CI-CD
