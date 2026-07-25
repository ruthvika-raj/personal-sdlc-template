# Plan: Phase 2 — Account validation & finish CRUD

**Date:** 2026-07-24 · **Branch:** `phase-2-accounts` · **Decisions:** `.agent/decisions.log` (Phase 2 entries)

## Design summary
Add proper input validation and complete the Account resource (update + delete).

- **IN:** `class-validator` + global `ValidationPipe { whitelist, forbidNonWhitelisted, transform }` · `CreateAccountDto`/`UpdateAccountDto` rules · `PATCH /accounts/:id` · `DELETE /accounts/:id` · tests.
- **OUT:** signup/activation email/verification (Phase 3), users, auth, pagination.
- **Validation strictness:** unknown fields → **400** (`forbidNonWhitelisted: true`).

## Blocks & chunks

### Block 1 — Validation
- [ ] 1.1 Install `class-validator` + `class-transformer`.
- [ ] 1.2 Global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })` in `main.ts`.
- [ ] 1.3 `CreateAccountDto`: `@IsString() @IsNotEmpty() @MaxLength(200) name`. Remove manual `if (!name)` from controller.
- [ ] 1.4 `UpdateAccountDto` via `PartialType(CreateAccountDto)`.

### Block 2 — Update & Delete (TDD)
- [ ] 2.1 RED: e2e — PATCH updates name; PATCH unknown id → 404; DELETE removes (then GET → 404); DELETE unknown id → 404; POST unknown field → 400; POST empty name → 400.
- [ ] 2.2 GREEN: `AccountsService.update(id, dto)` and `remove(id)` — both reuse `findOne(id)` (throws 404) then Prisma update/delete. Controller `@Patch(':id')`, `@Delete(':id')`.
- [ ] 2.3 REFACTOR: keep green.

### Block 3 — Verify & document
- [ ] 3.1 Full suite green; live curl (create → patch → delete → 404).
- [ ] 3.2 Update roadmap, BUGS (D-3 resolved), history. Commit.

## Notes
- Tests need Docker Postgres running.
- `transform: true` lets DTO class instances be created from plain bodies (needed for class-validator).
