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

## ✅ Phase 15 — Pipeline querying (filter, sort, paginate)
- [x] `GET /jobs/:jobId/candidates` now takes `sortBy` (`aiScore`/`createdAt`/`stage`), `order`,
      `stage`, `minScore`, `scored`, `limit` (default 20, max 100) and `offset` — makes Phase 14's
      scores actually usable (before this, a 96 and a 0 sat interleaved by `createdAt`)
- [x] **Breaking change:** response is now an envelope `{ data, total, limit, offset }`; `total`
      respects filters but ignores paging, so a client can render "showing 20 of 42". Done now
      because the only consumers were 4 of our own test call sites
- [x] **Unscored candidates sort LAST in both directions** (`nulls: 'last'`) — Postgres defaults to
      NULLS FIRST on DESC, which would rank every unscored candidate above the best match. An
      unscored candidate is unknown, not bad
- [x] `sortBy` is an allow-list enum, not a passthrough column name; `page + total` come from one
      `$transaction` so they stay consistent
- [x] First non-AI phase in three: zero model calls, zero spend. 23 new e2e tests (138 total)
- [x] **Live verified:** ranked best-first and worst-first with unscored last both times;
      `minScore=50` inclusive; `scored=false`; `limit=2&offset=2` paging with `total` still 5;
      and `?sortby=aiScore` (misspelled) correctly 400s instead of being silently ignored

## ✅ Phase 16 — AI credits (usage tracking + limits)
- [x] `Account.aiCreditsUsed` / `aiCreditLimit` (default 100); 1 credit per AI call, both
      description generation and scoring
- [x] **Atomic conditional UPDATE** — `SET used = used + 1 WHERE id = $1 AND used < limit`, with
      0 affected rows meaning "full". The project's **first raw SQL**, because Prisma's `where`
      compares a column to a *value*, not to another column
- [x] **Reserve-then-refund:** a credit is claimed before the model call and given back on failure,
      so a 503/502 costs the caller nothing while the atomic guard still holds
- [x] `GET /ai/credits` → `{ used, limit, remaining }` — a quota you cannot inspect is a trap
- [x] Exhausted → **402 Payment Required** (not 429: retrying an exhausted quota never succeeds),
      and the provider is never invoked
- [x] **The race test proves itself:** swapping in the naive read-check-increment made 13 of 15
      concurrent requests pass a limit of 5. The atomic version lands exactly on 5, every time
- [x] **Live verified:** real Gemini call spent exactly 1 credit; exhausted quota returned 402 with
      the balance untouched; and a genuine provider failure (server run with an invalid key)
      returned 503 with the credit refunded

## ✅ Phase 17 — Bulk scoring on a queue (Redis + BullMQ)
- [x] **Redis + BullMQ** added (the PDF's stated stack); `redis:7-alpine` in compose on **6399**
      (6379 was taken by a native redis-server, same story as Postgres → 5544)
- [x] `POST /jobs/:jobId/candidates/score-all` → **202 Accepted** `{ batchId, queued }`;
      `GET /jobs/:jobId/scoring-batches/:batchId` for progress
- [x] `ScoringBatch` in Postgres — Redis holds the **work**, Postgres holds the **record**, so a
      flush/restart can't erase what happened. Counters use atomic `{ increment: 1 }`
- [x] Worker concurrency 5, in-process for now (splitting it out is a *deployment* change; the
      queue boundary is already the seam)
- [x] Defaults to `onlyUnscored` so bulk never re-spends credits on already-scored candidates;
      `?rescore=true` opts back in
- [x] Per-item credit reserve reusing Phase 16; one failing candidate marks `failed` and the batch
      carries on rather than dying
- [x] **Live verified against real Gemini:** 4 candidates, 202 returned instantly, batch completed
      in **4.7s** (≈34s if serial — concurrency doing its job), exactly 4 credits consumed, and the
      ranked pipeline came back **92 / 50 / 20 / 0**

## ✅ Phase 18 — The retriever: embeddings + PgVector similarity search
*The marquee recommender begins. Split along `RecSys_Architecture.pdf`'s own layering —
this is the **retriever** only; LLM reranking is Phase 19, business ranking after that.*
- [x] **pgvector switched on at last** (`CREATE EXTENSION vector`) — the `pgvector/pgvector:pg16`
      image has been sitting in compose since Phase 0 for exactly this moment
- [x] `Candidate.embedding vector(768)` + `embeddingModel` + `embeddedAt`, with an **HNSW index**
      (`vector_cosine_ops`) created now, while the table is small and building it is free
- [x] `embed()` as a **third method on the same `AiProvider` port** — `gemini-embedding-2`
      truncated to **768 dims** (Matryoshka), pinned via `outputDimensionality`
- [x] Embeddings generated automatically on candidate create/update via a **second BullMQ queue**,
      and they deliberately **cost no AI credits** — credits price user-facing AI, not infrastructure
- [x] `GET /jobs/:jobId/recommendations?limit=&includeLinked=` — cosine distance (`<=>`), similarity
      as `1 - distance`; already-linked candidates excluded by default
- [x] `POST /candidates/embed-all` → **202** backfill for rows created before embeddings existed
- [x] **Tenancy enforced inside the SQL** (`WHERE c."accountId" = $1`), never after ranking — the
      single highest-risk line in the phase, with a dedicated test *and* a live check
- [x] **Live verified against real Gemini:** 5 candidates embedded in ~2s (`gemini-embedding-2`,
      `vector_dims` = 768), and a Kubernetes job ranked them
      **Platform 0.789 › SRE 0.745 › DevOps 0.704 › Frontend 0.668 › Designer 0.570** — the
      infrastructure people surfaced above the designer, by meaning alone, with no keyword matching.
      A second account running the **identical** job got `[]`
- [x] Linked-exclusion, `?includeLinked=true`, `embed-all` backfill and the 400/404/401 paths all
      confirmed live as well

## ⬜ Next — the AI layer, continued
- [ ] Per-call usage log for the PDF's "AI recruiting insights" analytics (distinct from the
      enforcement counter built here)
- [ ] Credit reset windows + plan→limit mapping — deferred deliberately to Subscriptions/billing,
      which owns the definition of a billing period
- [ ] Same query treatment for `GET /jobs` and `GET /candidates` (the PDF's "Paginated job list")
- [ ] **Phase 19 — the ranker:** rerank the retriever's shortlist with the Phase 14 LLM scorer, then
      business ranking rules on top (the remaining two layers of `RecSys_Architecture.pdf`)
- [ ] More AI flows: candidate summary (pros/cons/risks), AI suggested actions
- [ ] Recommender follow-ups: embed job descriptions for job→job similarity, hybrid keyword+vector
      search, ANN/recall tuning, re-embedding when the model id changes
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
