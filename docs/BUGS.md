# Bugs & Technical Debt

## Active

| ID | Severity | Phase | Description |
|----|----------|-------|-------------|
| — | — | — | _No active bugs._ |

## Debt (non-blocking)

| ID | Severity | Phase | Description |
|----|----------|-------|-------------|
| D-1 | Low | Foundations | Scaffold left sample `apps/backend/src/app.controller.ts` + `app.service.ts` (`"Hello World!"`). Safe to delete once a real feature replaces them. |
| D-2 | Low | Foundations | Postgres is *defined* in Docker but not connected to the app. Intentional — scheduled for Phase 1 (ORM + first table). |

## Resolved

| ID | Phase | Description | Resolution |
|----|-------|-------------|------------|
| R-1 | Foundations | Empty scaffold `.gitignore` nearly committed `node_modules`. | Added `.gitignore` before first commit. |
| R-2 | Foundations | supertest import (`import * as request`) caused false-red. | Switched to default import, matching scaffold. |
| R-3 | Foundations | Port 5432 held by native Postgres. | Moved Docker Postgres to 5544 via `POSTGRES_PORT`. |
| R-4 | Foundations | Lint warnings (e2e typing, floating `bootstrap()` promise). | Typed app `INestApplication<App>`; `void bootstrap()`. |
