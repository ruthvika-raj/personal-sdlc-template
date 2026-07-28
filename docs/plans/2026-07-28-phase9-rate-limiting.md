# Plan: Phase 9 — Login rate limiting

**Date:** 2026-07-28 · **Branch:** `phase-9-rate-limiting` · **Decisions:** `.agent/decisions.log` (Phase 9 entries)

## Design summary
Global request throttling + strict caps on the abuse-prone auth endpoints.

- **`@nestjs/throttler` v6**: `ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }])` (global 100/min); `ThrottlerGuard` as `APP_GUARD`.
- **`POST /auth/login`** → `@Throttle({ default: { ttl: 60000, limit: 5 } })` (5/min).
- **`POST /auth/forgot-password`** → `@Throttle({ default: { ttl: 60000, limit: 3 } })` (3/min).
- Exceeding a limit → **429 Too Many Requests**.
- **OUT:** distributed/Redis throttle storage (in-memory is fine for dev), D-7, per-user (vs per-IP) limits.

## Blocks & chunks

### Block 1 — Wire throttler
- [ ] 1.1 `ThrottlerModule.forRoot([...])` in AppModule; `{ provide: APP_GUARD, useClass: ThrottlerGuard }`.
- [ ] 1.2 `@Throttle(...)` on login (5/min) and forgot-password (3/min) in AuthController.

### Block 2 — Tests (TDD)
- [ ] 2.1 **Guard existing suites:** in `auth.e2e`, `users.e2e`, `accounts.e2e` beforeAll, `.overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })` so their many requests don't trip the limits.
- [ ] 2.2 RED: new `rate-limit.e2e-spec.ts` (real throttler, no override) — 6 rapid `/auth/login` → 6th is 429. Run — fails (no throttling yet)... implement in 1.x first, so this is GREEN-on-first-run for the endpoint; RED is the "existing suites 429" breakage which the overrides fix.
- [ ] 2.3 GREEN: overrides in place; new throttle test passes; full suite green.

### Block 3 — Verify & document
- [ ] 3.1 Full suite green; live: 6 rapid logins → 6th 429; normal single login still 200.
- [ ] 3.2 Update DEV_SETUP (rate limits), roadmap, history, gotchas (throttler-in-tests). Commit.

## Risks / gotchas
- **Throttler breaks existing tests:** they make >5 login calls per file from one IP → 429. Fix by overriding the guard in those suites; test throttling only in the dedicated file.
- Each e2e file has its own app → its own in-memory throttler state (good — isolation).
- ttl is in **milliseconds** in throttler v6.
- Tests need Docker Postgres.
