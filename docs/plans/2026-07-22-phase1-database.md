# Plan: Phase 1 — Database & first entity (Account)

**Date:** 2026-07-22 · **Branch:** `phase-1-database` · **Decisions:** `.agent/decisions.log` (Phase 1 entries)

## Design summary
Wire NestJS → Postgres with **Prisma**. Create a minimal **Account** table and expose **Create / Read-one / List**, all tested against the real Docker Postgres. Introduces Prisma schema, migrations, and NestJS dependency injection (`PrismaService` → `AccountsService`).

- **IN:** Prisma setup · `Account { id uuid, name, createdAt }` + migration · `POST /accounts`, `GET /accounts/:id`, `GET /accounts` · e2e tests vs real Postgres.
- **OUT:** auth, validation beyond "name required", relations/other tables, update/delete, pagination.
- **DB URL:** `postgresql://rats:rats_dev_password@localhost:5544/rats` (matches Docker `.env`, port 5544). Stored in git-ignored `apps/backend/.env`.

## Blocks & chunks

### Block 1 — Prisma setup & Account migration
- [ ] 1.1 `prisma init`; set `DATABASE_URL` in `apps/backend/.env`.
- [ ] 1.2 Define `Account` model in `prisma/schema.prisma`.
- [ ] 1.3 `prisma migrate dev --name init_account` → creates table. Verify table exists in Postgres.

### Block 2 — Prisma wired into NestJS (DI)
- [ ] 2.1 `PrismaService` (extends PrismaClient, connects on init) + `PrismaModule`.

### Block 3 — Accounts feature (TDD)
- [ ] 3.1 RED: e2e test — `POST /accounts` creates, `GET /accounts/:id` reads it back, `GET /accounts` lists it. Watch it fail (404).
- [ ] 3.2 GREEN: `CreateAccountDto`, `AccountsService` (create/findOne/findAll via Prisma), `AccountsController`, `AccountsModule`; register in `AppModule`.
- [ ] 3.3 REFACTOR: tidy; keep green.

### Block 4 — Verify & document
- [ ] 4.1 Full suite green; live smoke via `curl` (create → get → list).
- [ ] 4.2 Update `docs/DEV_SETUP.md` (Prisma commands), roadmap, history. Commit.

## Notes / risks
- Prisma 7.x: uses the newer `prisma-client` generator with an `output` path; generated client imported from that path.
- Tests share the dev DB → list assertions check "contains created account", not exact counts, to stay isolation-safe.
