# Project History

**Project Goal:** Build **HireQ / rATS** — an enterprise-grade, multi-tenant B2B **AI-powered Applicant Tracking System (ATS)** — end-to-end, while deeply learning every concept, code snippet, and the underlying system design. The reference design (see `rATS_system/rATS_system.pdf` + `RecSys_Architecture.pdf`) targets a microservice architecture (NestJS, Postgres + PgVector, Redis, BullMQ→Kafka, OpenSearch, Prometheus/Grafana/Tempo/Loki) with 9 core AI workflows and a candidate recommender system (hard filter → retriever → ranker → business ranking).

**Target Audience:** Two lenses — (1) *end users of the product:* SMB-to-enterprise HR teams and hiring agencies (B2B); (2) *the builder:* a CS major who is new to coding and wants to understand every part while building it. Learning + system-design mastery is a first-class goal, not just shipping.

---

## Core Philosophy

### The Problem This Solves

[Describe the pain point or inefficiency your project addresses]

**Before this project:**
- [Pain point 1]
- [Pain point 2]

**After this project:**
- [Improvement 1]
- [Improvement 2]

---

## Key Design Decisions

### 1. [Decision Name]

**The Problem:** [What challenge did this address?]

**The Solution:** [How did you solve it?]

**Before/After:**
```
Before: [Previous state]
After:  [Improved state]
```

**Impact:** [What changed as a result?]

**What I Learned:** [Key insight from this decision]

---

## Session Log

| Date | What I Did | Key Decisions | Next Steps |
|------|-----------|---------------|------------|
| 2026-07-22 | Ran `/start`: reviewed both rATS PDFs + existing React frontend mock. Captured project goal & audience. | (1) Approach: **foundations first** — build local dev env + NestJS backend skeleton + Postgres before features. (2) Backend: **none yet, build fresh**. (3) Builder is **new to coding — explain everything**. Scope the huge design down to thin vertical slices over time. | `/brainstorm` the foundational architecture & local dev setup. |
| 2026-07-22 | Ran `/brainstorm` for the **Foundations** phase. Wrote PRD `docs/plans/2026-07-22-foundations-design.md`; logged 5 decisions to `.agent/decisions.log`. | (1) **Monorepo, plain folders** (no Nx/Turbo yet). (2) **TypeScript + NestJS** backend. (3) **Postgres via Docker** (docker-compose). (4) First milestone = **NestJS server + `GET /health` only**, no DB. (5) **Scope locked**: no features/DB-schema/AI/other-services this phase. | `/plan` — break the Foundations PRD into small TDD-ready tasks with exact file paths. |
| 2026-07-22 | Ran `/plan` for Foundations. Wrote `docs/plans/2026-07-22-foundations.md`: 4 blocks, TDD chunks with exact files/tests/commands. Verified local tooling (Node 25, npm 11, Docker 29, git — all present). | Backend-only phase (frontend/Supabase pre-flight steps N/A). Work on a `foundations` branch, commit per chunk. `/health` built test-first. DB defined via `pgvector/pgvector` image but not connected. | `/build` — execute the plan chunk by chunk (RED→GREEN→REFACTOR→COMMIT). |
| 2026-07-22 | Ran `/build` for Foundations on branch `foundations`. Scaffolded NestJS in `apps/backend`; built `GET /health` test-first (RED 404 → GREEN → refactored into `HealthModule`); added `docker-compose.yml` (pgvector pg16); wrote `docs/DEV_SETUP.md`. 4 atomic commits. All tests green; server + Postgres verified live. | Fixed empty scaffold `.gitignore` (node_modules was about to be committed). Hit real failure modes & handled both: supertest needs default import (`import request from 'supertest'`); native Postgres already on **5432** → moved Docker Postgres to **5544** via `POSTGRES_PORT`. pgvector 0.8.5 confirmed available. `start:prod` needs a build (documented). | `/audit` — verify Foundations against the PRD success criteria, then `/closeout`. |
| 2026-07-22 | Ran `/audit` (PASS — all PRD criteria met, build clean, lint→0), `/kaizen` (5 workflow improvements applied to `/build` + `/plan`), and `/closeout`. Created `PROJECT_ROADMAP.md`, `docs/BUGS.md`, `docs/lessons_learned.md`, `.agent/gotchas.md`. | **Phase 0 (Foundations) COMPLETE.** Lessons captured in `docs/lessons_learned.md` + `.agent/gotchas.md`. No active bugs; 2 low-debt items logged (sample scaffold files, DB-not-connected — intentional). | **Phase 1** — pick the ORM (Prisma vs TypeORM), connect Postgres, first real table. Start with `/brainstorm`. |
| 2026-07-23 | **Phase 1 built** on branch `phase-1-database`. `/brainstorm` chose **Prisma**, minimal **Account** table, and Create/Read-one/List. `/build`: Prisma 7 wired to Postgres via `@prisma/adapter-pg`; migration; `PrismaService`/`PrismaModule` (DI); `AccountsModule` with `POST/GET/GET :id`; e2e test create→read→list vs real Postgres. All green (unit 1, e2e 3); lint 0; build clean; live curl verified (201 create, 200 list). `/audit` PASS (added 400/404 tests), `/closeout` done. | Hit several **Prisma 7** gotchas & solved each (all logged in `.agent/gotchas.md`): needs a driver adapter; `.env` not auto-loaded (used `dotenv`); Jest needs `--experimental-vm-modules` for the wasm compiler; Jest `.js`→`.ts` moduleNameMapper; build output moved to `dist/src/main`. Tests now require Docker Postgres running. | Phase 1 CLOSED. |
| 2026-07-24 | **Phase 2 built** on branch `phase-2-accounts`. `/brainstorm`: scope = validation + finish CRUD; unknown fields → 400. `/build`: `class-validator` + global **ValidationPipe via `APP_PIPE`** (whitelist/forbidNonWhitelisted/transform); `CreateAccountDto` rules + `UpdateAccountDto` (PartialType); `PATCH` + `DELETE` reusing `findOne()` for 404; removed manual check. TDD +5 e2e (10 total); all green; lint 0; build clean; live curl verified (patch 200, unknown-field 400, delete 200, then 404). `/audit` PASS, `/closeout` done. | **APP_PIPE gotcha:** a `ValidationPipe` set only in `main.ts` does NOT apply in e2e tests (they use `createNestApplication()`, skipping `main.ts`) — register via `APP_PIPE` provider so it applies in tests AND prod. Resolved debt D-3. Phase 2 CLOSED. |
| 2026-07-25 | **Phase 3 built** on branch `phase-3-signup`. `/brainstorm`: Account-level signup; Mailpit email; opaque token+expiry; unique email→409. `/build`: migration (email unique, status enum, token+expiry); Mailpit in docker-compose + `MailService` (nodemailer); `POST /accounts/signup` + `GET /accounts/verify`; token omitted from responses; CreateAccountDto now requires email. TDD +6 e2e (15 total); unit 1; lint 0; build clean. **Live verified through real Mailpit:** signup→email captured→extracted link→verify→ACTIVE. `/audit` PASS (added invalid-email test), `/closeout` done. | User consent required + given to reset dev DB (adding required unique `email` to a table with rows). Gotchas logged: static route (`verify`) must precede `:id`; Prisma 7 `migrate dev` needs a TTY → used `migrate diff` + `migrate deploy`. Tests stub the mailer (need Postgres, not Mailpit). Phase 3 CLOSED. |
| 2026-07-25 | **Phase 4 built** on branch `phase-4-users`. `/brainstorm`: relations only; User+role(OWNER/MEMBER); add-user+list+get. `/build`: additive migration (User table, unique email, FK cascade); `Account 1→many User`; signup nested-creates default OWNER user; `POST/GET /accounts/:accountId/users` + `GET /users/:id`; extracted shared `isUniqueViolation`. TDD +9 e2e (24 total); unit 1; lint 0; build clean. **Live verified:** signup→OWNER; add MEMBER; list shows both; delete account cascade-removes users. `/audit` PASS (added invalid-email + cascade tests), `/closeout` done. | Additive migration (no reset/consent needed). Learned nested create (`users: { create }`), foreign keys, `onDelete: Cascade`, and account-scoped nested routes. Phase 4 CLOSED. |
| 2026-07-25 | **Phase 5 built** on branch `phase-5-auth`. `/brainstorm`: JWT (stateless); @nestjs/jwt + custom guard; bcryptjs; require ACTIVE to login. `/build`: `User.passwordHash` (migration); bcrypt hashing at signup/add-user; `POST /auth/login`→JWT (401 generic creds, 403 unverified); `GET /auth/me` behind custom `JwtAuthGuard`; passwordHash omitted everywhere. TDD +7 e2e (33 total); unit 1; lint 0; build clean. **Live verified:** signup→403 pre-verify→verify→login(JWT)→/auth/me; 401 without/bad token/wrong pw. `/audit` PASS (added no-password + missing-password tests), `/closeout` done. | Build gotchas: decorated param type needs `import type` (isolatedModules); `@nestjs/jwt` `expiresIn` string hits a branded type → used seconds (number). Check creds before status to avoid leaking account existence. Phase 5 CLOSED. |
| 2026-07-27 | **Phase 6 built** on branch `phase-6-rbac`. `/brainstorm`: RBAC only; role-based; protect the user-management pair. `/build`: `@Roles` decorator + `RolesGuard` (role) + `AccountMembershipGuard` (tenancy); protected POST (OWNER+own account) & GET (any member+own account) `/accounts/:accountId/users`; AuthModule exports guards+JwtModule, UsersModule imports it; reworked users e2e to authenticate. TDD +5 authz cases (38 e2e total); unit 1; lint 0; build clean. **Live verified:** 401 no token · 201 owner · 403 tenancy · 403 role · 200 member list. `/audit` PASS (clean, no changes), `/closeout` done. | Guard order matters (JwtAuthGuard first). With tenancy on, "missing account" via these routes → 403 not 404 (old path unreachable). Guards need deps exported from AuthModule. Pushed all 7 branches to GitHub. Phase 6 CLOSED. |
| 2026-07-27 | **Phase 7 built** on branch `phase-7-auth-hardening`. `/brainstorm`: refresh tokens; stateful + rotation, single session. `/build`: `User.refreshTokenHash` (SHA-256; migration); access 15m + refresh 7d (separate secret + jti); login→`{accessToken,refreshToken}`; `POST /auth/refresh` (verify+compare hash→rotate; reuse/invalid→401); `POST /auth/logout` (clear hash→revoke). TDD +5 e2e (43 total); unit 1; lint 0; build clean. **Live verified:** login→refresh(rotate)→reuse-old(401)→logout→refresh(401). `/audit` PASS (added access-as-refresh test), `/closeout` done, branch pushed. | Two refresh tokens signed in the same second are IDENTICAL ({sub}+iat) → rotation no-op; fixed with a random `jti`. Non-exported return type (`Tokens`) broke build (TS4053) → export it. SHA-256 (deterministic) for the stored hash, not bcrypt. Phase 7 CLOSED. |
| 2026-07-28 | **Phase 9 built** on branch `phase-9-rate-limiting`. `/brainstorm`: login rate limiting; global default + strict login & forgot-password. `/build`: `@nestjs/throttler` global 100/min (`ThrottlerGuard` as `APP_GUARD`); `@Throttle` on login (5/min) + forgot-password (3/min) → 429. Dedicated `rate-limit.e2e` proves 429; existing suites override `ThrottlerStorage` (no-op). TDD +2 e2e (53 total); unit 1; lint 0; build clean. **Live verified:** 6 rapid logins → 1-5 401, 6th 429. Closes D-6. | Global `APP_GUARD` ThrottlerGuard can't be disabled via `overrideGuard` in tests → override `ThrottlerStorage` instead; throttler v6 `ttl` is ms. | **Next** — D-7 or pivot to the rATS product domain. Consider `/audit`+`/closeout` for Phase 9 first. |
| 2026-07-27 | **Phase 8 built** on branch `phase-8-password-reset`. `/brainstorm`: password reset; always-200 anti-enumeration. `/build`: `User.resetTokenHash`(SHA-256)+`resetTokenExpiresAt`(1h) migration; `MailService.sendPasswordReset`; `POST /auth/forgot-password` (always 200, mail only if user exists); `POST /auth/reset-password` (new bcrypt hash, clear reset fields, clear refreshTokenHash→revoke; invalid/expired→400). TDD +5 e2e (49 total); unit 1; lint 0; build clean. **Live via Mailpit:** forgot→reset link→reset→old pw 401 / new pw 200. | Reused verification token+email (Phase 3), bcrypt (Phase 5), session revocation (Phase 7). Tests read the raw token from the mocked `sendPasswordReset` args. AuthService now injects MailService (AuthModule imports MailModule). | **Phase 9** — rate limiting / D-7. Consider `/audit`+`/closeout` for Phase 8 first. |
