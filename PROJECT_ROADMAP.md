# Project Roadmap — rATS / HireQ

An enterprise B2B AI Applicant Tracking System, built in small vertical slices.
Design north star: `rATS_system/hireq.pdf` + `RecSys_Architecture.pdf`.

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

## ✅ Phase 14 — AI match scoring (candidate ↔ job)
- [x] `scoreCandidate()` added as a **second method on the existing `AiProvider` port** — no new
      module, no new DI wiring, which is the evidence Phase 13's abstraction was worth building
- [x] `Application.aiScore / aiReasoning / aiScoredAt / aiModel` (all nullable → additive
      migration, no backfill); `aiModel` keeps old scores interpretable when model ids drift
- [x] `POST /jobs/:jobId/candidates/:candidateId/score` — re-scoring overwrites and refreshes
      `aiScoredAt`; scores surface on `GET /jobs/:jobId/candidates`, making it a ranked shortlist
- [x] Score validated at **runtime** as an integer 0–100 (`150`, `-5`, `82.5`, `"high"` all → 502),
      checked *before* the write so a bad reply can't overwrite a good score
- [x] **Deliberate PDF divergence:** scoring is explicit, not automatic on link — auto-scoring
      would turn a ~50ms write into a multi-second one that fails when Gemini is down. The PDF's
      auto-behaviour needs BullMQ underneath it first (see `.agent/decisions.log`)
- [x] **Live verified — the scores actually discriminate:** strong fit **96**, partial fit **20**,
      unrelated fit **0** on the same job, with reasoning naming the specific gaps. This was the
      real risk: a prompt that clustered everything around 75 would have been decorative

## ⬜ Next — the AI layer, continued
- [ ] Credit tracking/limits (the PDF's "Credit Tracking and limits") — now more relevant, since
      each scored candidate is a paid API call
- [ ] Rank/sort/filter a job's pipeline by `aiScore`; bulk-score a whole pipeline
- [ ] More AI flows: candidate summary (pros/cons/risks), AI suggested actions
- [ ] Later AI: embeddings + PgVector recommender (retriever → ranker → business ranking)
- [ ] Async generation via BullMQ — measured **~3-8.5s per call** on 2026-07-29, with one 112s
      outlier on a cold first call, all held synchronously on a Node handler. Fine for one user
      clicking a button; bulk-scoring a pipeline is the trigger to queue it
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
