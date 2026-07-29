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

## ✅ Phase 13 — AI layer begins: AI Assist (generate a job description)
- [x] `AI_PROVIDER` port + `AiProvider` interface — the seam every later AI flow reuses
- [x] `POST /jobs/:jobId/ai/description { goal? }` → `{ enhancedDescription, keywords[] }` (a
      suggestion; never written to the Job — accepting it is `PATCH /jobs/:id`)
- [x] Google Gemini (`@google/genai`, `gemini-3.6-flash`) with structured JSON output
      — *note: the roadmap originally said "Claude/LLM"; Gemini was chosen to match the mock
      frontend and keep one provider across the stack (see `.agent/decisions.log`)*
- [x] Deterministic fake provider in every e2e test → suite runs offline, free, no key
- [x] Deliberate failure mapping: 503 unavailable/unconfigured · 502 malformed model reply ·
      404 cross-account · 400 bad goal · 401 no token; app still boots with no key
- [x] **Live call verified against the real Gemini API** (2026-07-29): 201 in ~8.5s; a scrappy
      one-line brief became a full description + 7 extracted keywords; schema held; the `goal`
      demonstrably steers register (980 chars "compelling/inclusive" vs 446 "short/blunt"); the
      Job row stayed untouched, confirming suggestion-not-auto-save against the DB; the model
      invented no salary/location/benefits

## ⬜ Next — the AI layer, continued
- [ ] Persist AI output + credit tracking/limits (the PDF's "Credit Tracking and limits")
- [ ] More AI flows: candidate ↔ job match scoring, candidate summary (pros/cons/risks)
- [ ] Later AI: embeddings + PgVector recommender (retriever → ranker → business ranking)
- [ ] Async generation via BullMQ — measured **~8.5s per call** on 2026-07-29, held synchronously
      on a Node handler. Fine for one user clicking a button; the trigger to queue it is the first
      bulk operation (e.g. "score 200 candidates")
- [ ] Jobs/pipelines cont., filters/search/pagination · Subscriptions/billing
- [ ] Small follow-ups: D-7 (extend guards), invite user + invite email

## ⬜ Later — the rest of the rATS domain (from the PDF)

*(Consolidated 2026-07-29: this was two near-identical lists that still included
User management and RBAC, both finished back in Phases 4 and 6.)*

- [ ] Subscriptions (SKUs/plans), billing & payment gateway; plan → feature/limit mapping
- [ ] Hiring pipelines: customisable phases, templates, kanban screening/hiring stages
- [ ] Remaining AI flows + the recommender (retriever → ranker → business ranking, PgVector)
- [ ] Candidate central store (public sourcing) + universal candidate search
- [ ] Calendar/meetings, AI slot suggestions; data & job-portal connectors
- [ ] Agency flows: company contracts, shared jobs, invoices; department/company namespacing
- [ ] Split into further microservices (workers, notifications, search, billing …)
- [ ] Wire the existing React frontend to the real backend
- [ ] Observability (Prometheus/Grafana, Tempo/Loki), sharding, multi-region, CI/CD
