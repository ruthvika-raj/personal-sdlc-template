# Bugs & Technical Debt

## Active

| ID | Severity | Phase | Description |
|----|----------|-------|-------------|
| — | — | — | _No active bugs._ |

## Debt (non-blocking)

| ID | Severity | Phase | Description |
|----|----------|-------|-------------|
| D-1 | Low | Foundations | Scaffold left sample `apps/backend/src/app.controller.ts` + `app.service.ts` (`"Hello World!"`). Safe to delete once a real feature replaces them. |
| D-3 | Low | Phase 1 | Input validation is a manual `if (!name)` check in the controller. Replace with `class-validator` + a global `ValidationPipe` in Phase 2. |
| D-4 | Low | Phase 1 | `AccountsService` has no isolated unit tests (covered indirectly by e2e). Add focused unit tests when logic grows. |

## Resolved

| ID | Phase | Description | Resolution |
|----|-------|-------------|------------|
| R-1 | Foundations | Empty scaffold `.gitignore` nearly committed `node_modules`. | Added `.gitignore` before first commit. |
| R-2 | Foundations | supertest import (`import * as request`) caused false-red. | Switched to default import, matching scaffold. |
| R-3 | Foundations | Port 5432 held by native Postgres. | Moved Docker Postgres to 5544 via `POSTGRES_PORT`. |
| R-4 | Foundations | Lint warnings (e2e typing, floating `bootstrap()` promise). | Typed app `INestApplication<App>`; `void bootstrap()`. |
| R-5 | Phase 1 | Prisma 7 needed a driver adapter / `.env` not auto-loaded / Jest wasm+`.js` issues. | `@prisma/adapter-pg` + `dotenv`; Jest `--experimental-vm-modules` + `.js`→`.ts` mapper. See `.agent/gotchas.md`. |
| R-6 | Phase 1 | Account 400 (no name) and 404 (unknown id) paths were implemented but untested. | Added e2e tests during `/audit`; both green. |
