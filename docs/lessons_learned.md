# Lessons Learned

Newest entries at the top.

## 2026-07-22 — Foundations phase

- **Watch the RED for the *right* reason.** The first `/health` test failed with `request is not a function` (a supertest import mistake), not the intended 404. TDD's "watch it fail" step is what surfaced it — a false-green would have hidden a broken test. Always confirm the failure is the one you expected.
- **Match the scaffold's conventions.** The generated e2e test used `import request from 'supertest'` and typed the app as `INestApplication<App>`. Copying those exactly avoids import errors and lint warnings.
- **Code generators can emit an empty `.gitignore`.** `nest new` left one blank, and `git add` was about to stage ~30k `node_modules` files. Always verify the ignore before the first commit.
- **Local ports collide.** A native Postgres already held 5432, so Docker's Postgres needed a different host port (5544). Making ports env-overridable in the plan paid off immediately.
- **The Docker CLI can exist while the daemon is off.** `docker --version` worked but `docker compose up` failed until Docker Desktop was started.
- **Right run command matters.** `start:prod` runs `dist/` and needs a prior `build`; use `start`/`start:dev` for local smoke tests.
- **Small vertical slices work.** Scoping Foundations to just "server + `/health` + DB defined" produced a clean, fully-understood first win without drowning in the 12-service design.
