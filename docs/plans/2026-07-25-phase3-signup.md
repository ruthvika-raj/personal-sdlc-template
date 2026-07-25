# Plan: Phase 3 — Account signup & verification

**Date:** 2026-07-25 · **Branch:** `phase-3-signup` · **Decisions:** `.agent/decisions.log` (Phase 3 entries)

## Design summary
Public signup that creates a `PENDING` account, emails an activation link (captured by Mailpit), and a verify endpoint that flips the account to `ACTIVE`.

- **Model (Account-level):** add `email` (unique), `status` (`PENDING`/`ACTIVE`, default `PENDING`), `verificationToken?`, `verificationTokenExpiresAt?`.
- **Email:** Mailpit in Docker (SMTP `localhost:1025`, web inbox `localhost:8025`) via `nodemailer`.
- **Token:** opaque 32-byte random (Node `crypto`), 24h expiry, stored on the account, cleared on verify.
- **Duplicate email → 409** (map Prisma `P2002`).
- **OUT:** passwords/login/auth, User entity/roles, resend email, rate limiting, HTML templating engine, token hashing at rest.

## Blocks & chunks

### Block 1 — Schema migration
- [ ] 1.1 Edit `schema.prisma`: `AccountStatus` enum + new fields (email `@unique`, status default PENDING, token fields nullable).
- [ ] 1.2 `prisma migrate reset --force` (dev data is disposable) then `migrate dev --name account_signup_fields`; `prisma generate`.

### Block 2 — Mail infrastructure
- [ ] 2.1 Add `mailpit` service to `docker-compose.yml`; add MAIL_* + APP_BASE_URL to `apps/backend/.env` + `.env.example`.
- [ ] 2.2 Install `nodemailer` (+ `@types/nodemailer`). `MailService` (nodemailer transport) + `MailModule` (exports MailService).

### Block 3 — Signup & verify (TDD)
- [ ] 3.1 RED: e2e — signup returns 201 + PENDING (no token leaked); verify(valid) → ACTIVE; verify(invalid) → 400; verify(expired) → 400; duplicate email → 409.
- [ ] 3.2 GREEN: `SignupDto` (name, email IsEmail); `AccountsService.signup()` (create PENDING + token + send mail; catch P2002 → 409) and `verify()` (find by token, check expiry, set ACTIVE, clear token). Controller `@Post('signup')` + `@Get('verify')` — **declare `verify` before `:id`** (route ordering gotcha).
- [ ] 3.3 REFACTOR: strip token fields from responses; keep green.

### Block 4 — Reconcile existing create
- [ ] 4.1 `CreateAccountDto`: add `email` (IsEmail). Update existing e2e create calls to include unique emails.

### Block 5 — Verify & document
- [ ] 5.1 Full suite green; live: signup → open Mailpit inbox → click/hit verify → ACTIVE.
- [ ] 5.2 Update DEV_SETUP (Mailpit), roadmap, history, gotchas. Commit.

## Risks / gotchas
- **Route ordering:** `GET /accounts/verify` must be declared before `GET /accounts/:id` or `verify` is captured as an id.
- **Migration on existing rows:** adding required unique `email` needs an empty table → `migrate reset` first (dev only).
- **Don't leak the token** in signup/verify responses.
- Tests need Docker Postgres **and** Mailpit running.
