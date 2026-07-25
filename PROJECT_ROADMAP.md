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

## ✅ Phase 2 — Account validation & finish CRUD
- [x] Input validation (class-validator + global ValidationPipe via APP_PIPE; unknown fields → 400)
- [x] Update account (`PATCH /accounts/:id`)
- [x] Delete account (`DELETE /accounts/:id`)

## ✅ Phase 3 — Account signup & verification
- [x] Signup flow (`POST /accounts/signup` → PENDING account + token)
- [x] Activation email (Mailpit in Docker; nodemailer) + verification (`GET /accounts/verify`)
- [x] Unique email (duplicate → 409); token expiry (24h)
- [ ] Default user creation — deferred to the User-management phase

## ⬜ Phase 4 — User management (per PDF) — next
- [ ] User entity + relation to Account (default user on signup)
- [ ] Invite user, user roles/permissions (RBAC), login/auth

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
