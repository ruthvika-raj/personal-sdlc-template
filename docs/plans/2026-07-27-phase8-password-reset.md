# Plan: Phase 8 — Password reset

**Date:** 2026-07-27 · **Branch:** `phase-8-password-reset` · **Decisions:** `.agent/decisions.log` (Phase 8 entries)

## Design summary
Forgot-password → emailed token → reset-password, reusing verification (token+email), bcrypt, and session-revocation patterns.

- **User fields:** `resetTokenHash` (SHA-256 of opaque token) + `resetTokenExpiresAt` (1h).
- **`POST /auth/forgot-password { email }`** → if user exists: store token hash+expiry, email link via Mailpit. **Always 200** (anti-enumeration).
- **`POST /auth/reset-password { token, newPassword }`** → find user by SHA-256(token), check expiry → set new bcrypt hash, clear reset fields, **clear `refreshTokenHash`** (revoke sessions). Invalid/expired → 400.
- **Secrets omitted** from all user responses (resetTokenHash, resetTokenExpiresAt).
- **OUT:** rate limiting, D-7, multi-use tokens.

## Blocks & chunks

### Block 1 — Schema
- [ ] 1.1 `User.resetTokenHash String?`, `resetTokenExpiresAt DateTime?`; additive migration (`diff`+`deploy`); `generate`.

### Block 2 — Mail + service + TDD
- [ ] 2.1 `MailService.sendPasswordReset(to, token)` (Mailpit; link to /auth/reset-password?token=).
- [ ] 2.2 RED: e2e — forgot(known)→200 + token emailed; forgot(unknown)→200 + no email; reset(valid)→200, old pw fails / new pw logs in; reset revokes sessions (old refresh→401); reset(invalid)→400; reset(expired)→400.
- [ ] 2.3 GREEN: `ForgotPasswordDto`, `ResetPasswordDto`; `AuthService.forgotPassword()` + `resetPassword()`; controller `POST /auth/forgot-password` + `/auth/reset-password` (both @HttpCode 200). Add reset fields to user `omit`.
- [ ] 2.4 REFACTOR: keep green.

### Block 3 — Verify & document
- [ ] 3.1 Full suite green; live via Mailpit: forgot → open inbox → reset → login with new password.
- [ ] 3.2 Update DEV_SETUP (reset flow), roadmap, history. Commit.

## Risks / gotchas
- Tests get the raw token from the **mocked** `sendPasswordReset` call args (it's emailed, not returned).
- Update the MailService mock in `auth.e2e` to include `sendPasswordReset`.
- SHA-256 (deterministic) so we can look up the user by token hash.
- Tests need Docker Postgres (+ Mailpit for the live demo only).
