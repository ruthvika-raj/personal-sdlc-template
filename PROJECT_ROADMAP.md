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

## ✅ Phase 4 — User management (relations)
- [x] User entity + Account relation (1→many, cascade delete)
- [x] Default OWNER user created on signup (nested create)
- [x] Add member / list account's users / get user; role field (OWNER/MEMBER, unenforced)

## ✅ Phase 5 — Authentication
- [x] Passwords hashed (bcryptjs); signup sets owner password, add-user optional
- [x] `POST /auth/login` → JWT (@nestjs/jwt); 401 generic bad creds, 403 if unverified
- [x] `GET /auth/me` protected by a custom JwtAuthGuard; passwordHash never returned

## ✅ Phase 6 — Authorization (RBAC)
- [x] `@Roles` decorator + `RolesGuard` (role) + `AccountMembershipGuard` (tenancy)
- [x] Protected user-management pair: add-user (OWNER + own account), list-users (any member + own account)
- [ ] Extend guards to remaining endpoints (follow-up, see D-7)

## ✅ Phase 7 — Auth hardening (refresh tokens)
- [x] Short access token (15m) + long refresh token (7d) with rotation
- [x] `POST /auth/refresh` (rotate; reuse/invalid → 401), `POST /auth/logout` (revoke)

## ✅ Phase 8 — Password reset
- [x] `POST /auth/forgot-password` (always 200, anti-enumeration) + emailed token
- [x] `POST /auth/reset-password` (new bcrypt hash, 1h token, revokes sessions; invalid/expired → 400)

## ✅ Phase 9 — Login rate limiting
- [x] Global 100/min throttle; strict caps on login (5/min) + forgot-password (3/min) → 429 (closes D-6)

## ✅ Phase 10 — Jobs foundation (product domain begins)
- [x] Job entity (title, description, status) belonging to Account + createdBy User
- [x] `@CurrentUser()` decorator; token-scoped, auth-required CRUD (cross-account → 404)
- [x] Enforced status lifecycle: DRAFT → PUBLISHED → ARCHIVED (illegal → 400)

## ✅ Phase 11 — Candidates foundation
- [x] Candidate entity (name, email, phone, headline, skills[]) belonging to Account + createdBy
- [x] Token-scoped auth CRUD incl hard delete; per-account-unique email (composite @@unique; dup → 409)

## ✅ Phase 12 — Job ↔ Candidate linking (applications)
- [x] `Application` join (job + candidate + stage) with `@@unique([jobId, candidateId])`
- [x] Cross-entity tenancy (both must be caller's account); add/list/move-stage/unlink; free-form stages

## ⬜ Next — the AI layer (original goal)
- [ ] **First AI workflow** (Claude/LLM): e.g. Create Job → AI Assist (generate JD), or candidate AI scoring vs a job
- [ ] Later AI: embeddings + PgVector recommender (retriever → ranker → business ranking)
- [ ] Jobs/pipelines cont., filters/search/pagination · Subscriptions/billing
- [ ] Small follow-ups: D-7 (extend guards), invite user + invite email

## ⬜ Later — the rATS domain (from the PDF)
- [ ] Subscriptions/plans & billing · Jobs & hiring pipelines · Candidates
- [ ] The 9 AI workflows + recommender system

## ⬜ Later — the rATS domain (from the PDF)
- [ ] Subscriptions/plans & billing · Jobs & hiring pipelines · Candidates
- [ ] The 9 AI workflows + recommender system (retriever → ranker → business ranking)
- [ ] Wire the existing React frontend to the real backend · observability · multi-region/sharding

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
