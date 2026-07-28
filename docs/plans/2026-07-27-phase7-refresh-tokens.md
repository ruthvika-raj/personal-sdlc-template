# Plan: Phase 7 — Auth hardening (refresh tokens)

**Date:** 2026-07-27 · **Branch:** `phase-7-auth-hardening` · **Decisions:** `.agent/decisions.log` (Phase 7 entries)

## Design summary
Short access token + long refresh token with rotation and revocation (single session).

- **Access token:** 15 min (JWT, existing `JWT_SECRET`).
- **Refresh token:** 7 days, signed with a **separate** `JWT_REFRESH_SECRET`; payload `{ sub }`.
- **Storage:** `User.refreshTokenHash` = SHA-256 of the current valid refresh token (queryable, deterministic).
- **Login** → `{ accessToken, refreshToken }`, stores the hash.
- **`POST /auth/refresh { refreshToken }`** → verify refresh JWT → load user → compare SHA-256 to stored → **rotate** (new pair, replace hash) → `{ accessToken, refreshToken }`. Reuse/invalid/expired/logged-out → 401.
- **`POST /auth/logout`** (JwtAuthGuard) → clear `refreshTokenHash` (revoke).
- **OUT:** rate limiting, password reset, multi-device sessions, auto-revoke-all on reuse.

## Blocks & chunks

### Block 1 — Schema + config
- [ ] 1.1 `User.refreshTokenHash String?`; additive migration (`diff` + `deploy`); `generate`.
- [ ] 1.2 `.env`/`.env.example`: `JWT_SECRET` (access), `JWT_EXPIRES_IN_SECONDS=900`, `JWT_REFRESH_SECRET`, `JWT_REFRESH_EXPIRES_IN_SECONDS=604800`.

### Block 2 — Token issuance + rotation (TDD)
- [ ] 2.1 RED: e2e — login returns accessToken + refreshToken; refresh(valid)→200 new pair; old refresh after rotation→401; refresh(garbage)→401; logout then refresh→401; access token still works on /auth/me.
- [ ] 2.2 GREEN: `token.util.ts` (`sha256Hex`); `RefreshDto`; `AuthService.issueTokens()` (sign access + refresh w/ explicit secret+expiry, store hash), refactor `login` to use it; `refresh()` (verify refresh secret, compare hash, rotate); `logout()` (clear hash). `AuthController`: `POST /auth/refresh`, `POST /auth/logout` (JwtAuthGuard).
- [ ] 2.3 REFACTOR: keep green; ensure refreshTokenHash never returned (it's on User; user responses already omit sensitive fields — add to omit).

### Block 3 — Verify & document
- [ ] 3.1 Full suite green; live: login → refresh (rotate) → reuse old (401) → logout → refresh (401).
- [ ] 3.2 Update DEV_SETUP (auth env), roadmap, history, gotchas. Commit.

## Risks / gotchas
- Sign/verify refresh with explicit `{ secret, expiresIn }` on the shared `JwtService` (don't need a 2nd JwtModule).
- Use SHA-256 (deterministic) for the stored hash so rotation compare works — not bcrypt (salted, non-queryable) — acceptable since the token itself is high-entropy.
- `refreshTokenHash` must never appear in a user response — add to the users `omit`.
- Tests need Docker Postgres.
