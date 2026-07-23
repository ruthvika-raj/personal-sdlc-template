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

## ⬜ Phase 1 — Database & first entity (next)
- [ ] Choose the ORM (Prisma vs TypeORM) — deliberate decision, its own `/brainstorm`
- [ ] Connect the NestJS app to Postgres
- [ ] First real table + migration (candidate: a minimal Account)
- [ ] Read/write it end-to-end with tests

## ⬜ Phase 2 — Account management (per PDF)
- [ ] Account signup, activation email, verification flow
- [ ] Default user creation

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
