# Plan: Phase 4 — User management (relations)

**Date:** 2026-07-25 · **Branch:** `phase-4-users` · **Decisions:** `.agent/decisions.log` (Phase 4 entries)

## Design summary
Introduce `User` related to `Account` (one Account → many Users). Create a default OWNER user on signup. Add/list/get users.

- **Model:** `User { id, email @unique, name?, role (OWNER|MEMBER, default MEMBER), accountId FK, createdAt }`; `Account.users User[]`; `onDelete: Cascade`.
- **Signup:** nested-create the default OWNER user (email = signup email) atomically with the account.
- **Endpoints:** `POST /accounts/:accountId/users`, `GET /accounts/:accountId/users`, `GET /users/:id`.
- **Errors:** missing account → 404; duplicate user email → 409 (P2002).
- **OUT:** auth/login, RBAC enforcement, invite emails, user update/delete, pagination.

## Blocks & chunks

### Block 1 — Schema migration
- [ ] 1.1 Add `UserRole` enum + `User` model + `Account.users` relation to `schema.prisma`.
- [ ] 1.2 Migration is additive (new table/enum) → `migrate diff --from-config-datasource --to-schema` > migration.sql; `migrate deploy`; `prisma generate`. (No data reset needed.)

### Block 2 — Users feature (TDD)
- [ ] 2.1 RED: e2e — add user under account (201, belongs to account); list account's users (contains added + default owner); get user (200); add under missing account → 404; list under missing account → 404; get missing user → 404; duplicate email → 409.
- [ ] 2.2 GREEN: `CreateUserDto` (email IsEmail, name? optional, role? IsIn OWNER/MEMBER); `UsersService` (create under account [verify account → 404, P2002 → 409], findByAccount [verify account → 404], findOne [404]); `UsersController` (`POST accounts/:accountId/users`, `GET accounts/:accountId/users`, `GET users/:id`); `UsersModule` (imports PrismaModule); register in AppModule.
- [ ] 2.3 GREEN: signup nested-creates default OWNER user; add e2e asserting signup produced 1 OWNER user with the signup email.
- [ ] 2.4 REFACTOR: keep green.

### Block 3 — Verify & document
- [ ] 3.1 Full suite green; live: signup → list users shows OWNER; add member → appears in list.
- [ ] 3.2 Update roadmap, history, gotchas (if any), DEV_SETUP if needed. Commit.

## Risks / gotchas
- Prisma 7 `migrate dev` needs a TTY → use `migrate diff` + `migrate deploy` (as Phase 3).
- Route: `GET /users/:id` is its own path; account-scoped routes use explicit `accounts/:accountId/users` paths.
- Don't forget `onDelete: Cascade` so deleting an account cleans up its users.
- Tests need Docker Postgres running.
