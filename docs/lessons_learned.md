# Lessons Learned

Newest entries at the top.

## 2026-07-23 — Phase 1: Database & first entity (Account)

- **Brand-new tool versions carry hidden tax.** Prisma 7 changed its whole connection model (driver adapters, WASM query compiler, no auto `.env`). Most of the phase's time went to *integration friction*, not our own logic. When a major dep is fresh, budget for that and read its errors literally.
- **`tsc` passing ≠ Jest passing.** `nest build` resolved the generated client's `.js` imports, but Jest's resolver didn't. Different toolchains, different resolvers — verify the one you actually ship/test with.
- **Prove it live *and* in tests.** When Jest choked on the WASM compiler, running the real server (`POST`/`GET` via curl) proved the app itself was fine and isolated the failure to the test sandbox. Two independent signals beat one.
- **Dependency injection clicked.** Seeing `PrismaService` constructor-injected into `AccountsService` made NestJS's module/provider wiring concrete rather than abstract.
- **Audits catch untested branches.** The 400/404 error paths were written but not tested until `/audit` flagged them. Implementing an error path and testing it are two separate acts.
- **Keep generated code out of git, automate its rebuild.** Git-ignore `generated/` + a `postinstall: prisma generate` so fresh clones just work.

## 2026-07-22 — Foundations phase

- **Watch the RED for the *right* reason.** The first `/health` test failed with `request is not a function` (a supertest import mistake), not the intended 404. TDD's "watch it fail" step is what surfaced it — a false-green would have hidden a broken test. Always confirm the failure is the one you expected.
- **Match the scaffold's conventions.** The generated e2e test used `import request from 'supertest'` and typed the app as `INestApplication<App>`. Copying those exactly avoids import errors and lint warnings.
- **Code generators can emit an empty `.gitignore`.** `nest new` left one blank, and `git add` was about to stage ~30k `node_modules` files. Always verify the ignore before the first commit.
- **Local ports collide.** A native Postgres already held 5432, so Docker's Postgres needed a different host port (5544). Making ports env-overridable in the plan paid off immediately.
- **The Docker CLI can exist while the daemon is off.** `docker --version` worked but `docker compose up` failed until Docker Desktop was started.
- **Right run command matters.** `start:prod` runs `dist/` and needs a prior `build`; use `start`/`start:dev` for local smoke tests.
- **Small vertical slices work.** Scoping Foundations to just "server + `/health` + DB defined" produced a clean, fully-understood first win without drowning in the 12-service design.
