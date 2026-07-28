# Bugs & Technical Debt

## Active

| ID | Severity | Phase | Description |
|----|----------|-------|-------------|
| — | — | — | _No active bugs._ |

## Debt (non-blocking)

| ID | Severity | Phase | Description |
|----|----------|-------|-------------|
| D-1 | Low | Foundations | Scaffold left sample `apps/backend/src/app.controller.ts` + `app.service.ts` (`"Hello World!"`). Safe to delete once a real feature replaces them. |
| D-4 | Low | Phase 1 | `AccountsService` has no isolated unit tests (covered indirectly by e2e). Add focused unit tests when logic grows. |
| D-5 | Low | Phase 3 | If sending the activation email fails, the `PENDING` account already exists but no email was sent. No "resend activation" endpoint yet. Add resend (and consider transactional create+send) in a later phase. |
| D-6 | Low | Phase 5 | ~~Refresh tokens (P7)~~, ~~password reset (P8)~~, ~~rate limiting (P9)~~ all done. Remaining: `JWT_SECRET`/`JWT_REFRESH_SECRET` are dev placeholders — set real secrets before any deployment. |
| D-7 | Med | Phase 6 | Only the user-management pair is authorization-protected. `GET /users/:id` and the Account CRUD endpoints (`POST/GET/PATCH/DELETE /accounts`) are still open — extend `@UseGuards`/`@Roles` + tenancy to them. |

## Resolved

| ID | Phase | Description | Resolution |
|----|-------|-------------|------------|
| R-1 | Foundations | Empty scaffold `.gitignore` nearly committed `node_modules`. | Added `.gitignore` before first commit. |
| R-2 | Foundations | supertest import (`import * as request`) caused false-red. | Switched to default import, matching scaffold. |
| R-3 | Foundations | Port 5432 held by native Postgres. | Moved Docker Postgres to 5544 via `POSTGRES_PORT`. |
| R-4 | Foundations | Lint warnings (e2e typing, floating `bootstrap()` promise). | Typed app `INestApplication<App>`; `void bootstrap()`. |
| R-5 | Phase 1 | Prisma 7 needed a driver adapter / `.env` not auto-loaded / Jest wasm+`.js` issues. | `@prisma/adapter-pg` + `dotenv`; Jest `--experimental-vm-modules` + `.js`→`.ts` mapper. See `.agent/gotchas.md`. |
| R-6 | Phase 1 | Account 400 (no name) and 404 (unknown id) paths were implemented but untested. | Added e2e tests during `/audit`; both green. |
| D-3 | Phase 2 | Manual `if (!name)` validation in the controller. | Replaced with class-validator + global ValidationPipe (APP_PIPE); manual check removed. |
