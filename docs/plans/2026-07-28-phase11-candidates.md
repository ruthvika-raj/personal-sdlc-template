# Plan: Phase 11 — Candidates (profile foundation)

**Date:** 2026-07-28 · **Branch:** `phase-11-candidates` · **Decisions:** `.agent/decisions.log` (Phase 11 entries)

## Design summary
Second product entity: a `Candidate` belonging to an Account, tenant-scoped, with per-account-unique email. Parallels Jobs.

- **Model:** `Candidate { id, name, email, phone?, headline?, skills String[] @default([]), accountId FK (cascade), createdById FK? (User, SetNull), createdAt, updatedAt }`, `@@unique([accountId, email])`. Reverse relations `Account.candidates`, `User.createdCandidates`.
- **Tenancy/authz:** token-scoped (account from JWT); all routes `JwtAuthGuard` + `@CurrentUser()`; cross-account → 404.
- **Endpoints:** `POST/GET/GET :id/PATCH :id/DELETE :id /candidates`. Duplicate email in-account → 409 (map P2002).
- **OUT:** job-linking, AI scoring, pipelines, resume, universal store, filters/search/pagination.

## Blocks & chunks

### Block 1 — Schema
- [ ] 1.1 `Candidate` model + reverse relations; additive migration (`diff`+`deploy`); `generate`.

### Block 2 — Candidates feature (TDD)
- [ ] 2.1 RED: `candidates.e2e-spec.ts` — create→201 (belongs to account, createdBy set, skills persist); duplicate email same account→409; same email different account→201; list contains; get 200; cross-account get→404; missing→404; update→200; update email to in-account dup→409; delete→200 then get→404; cross-account mutate→404; no-token→401; invalid email→400.
- [ ] 2.2 GREEN: `CreateCandidateDto`/`UpdateCandidateDto` (skills `@IsArray @IsString({each:true})`); `CandidatesService` (scoped by `user.accountId`; findOne 404; create/update catch P2002→409; remove); `CandidatesController` (`JwtAuthGuard`, `@CurrentUser`); `CandidatesModule` (PrismaModule, AuthModule); register in AppModule. Reuse `isUniqueViolation`.
- [ ] 2.3 REFACTOR: keep green.

### Block 3 — Verify & document
- [ ] 3.1 Full suite green; live: create → dup 409 → other-account same-email 201 → update → delete.
- [ ] 3.2 Update roadmap, history. Commit.

## Risks / gotchas
- `skills String[]` → Postgres `text[]`; validate with `@IsArray()` + `@IsString({ each: true })`.
- Composite unique means P2002 fires on `(accountId,email)` — map to 409 on create AND email-changing update.
- Reverse relations required on Account + User.
- Tests need auth (makeOwner) + ThrottlerStorage no-op + MailService mock + Docker Postgres.
