# Lessons Learned

Newest entries at the top.

## 2026-07-28 — Phase 11: Candidates

- **A green suite can still be flaky.** Everything passed while writing it, but the audit's re-run (all suites together) failed 9 tests — Jest's parallel workers saturated CPU/DB. "Passes alone, fails together" points at shared-resource contention; `--runInBand` fixed it. Always run the whole suite a couple of times before trusting it.
- **The right uniqueness is a modeling decision, not a default.** Users are globally unique, candidates are unique *per account* (composite key) — because the same person can belong to two accounts. Match the constraint to the real world.
- **Velocity is the payoff of good structure.** This entity was mostly assembly: reuse `@CurrentUser`, `isUniqueViolation`, the tenant-scoping pattern, the DTO/validation shape. When the Nth resource is fast and boring, the foundation was worth it.
- **Postgres arrays are first-class.** `skills String[]` maps to `text[]`; validate element-wise with `@IsString({ each: true })`. No join table needed for a simple list of scalars.

## 2026-07-28 — Phase 10: Jobs (product domain begins)

- **The platform pays dividends.** The first product resource needed almost no new *auth* work — it just reused JWT guards, relations, validation, and status-enum patterns. Investing in the foundation made the feature fast.
- **Tenancy is an identity fact, not a URL parameter.** Deriving the account from the JWT (`req.user.accountId`) and scoping every query by it is cleaner than nesting `/accounts/:id/...` and centralizes the rule in one place.
- **Verify ownership before mutating by id.** `update/publish/archive` update by `id`, but only after `findOne(user, id)` confirms the job is in the caller's account — otherwise a raw `update({ where: { id } })` would be a cross-tenant hole. Tested with an explicit cross-account write → 404.
- **State machines belong in the service.** Enforcing `publish` only from `DRAFT` (400 otherwise) keeps illegal states unreachable and is trivial to test transition-by-transition.
- **A tiny custom decorator improves every handler.** `@CurrentUser()` reads cleaner than `@Req()` + digging into `req.user`, and it types the payload.

## 2026-07-28 — Phase 9: Login rate limiting

- **A cross-cutting feature ripples into the whole test suite.** Turning on throttling made 17 *unrelated* tests fail (they log in many times). New global behavior forces you to decide, per test, whether it should apply — most should bypass it; one dedicated suite should exercise it for real.
- **Know how the framework registers a thing before you try to override it.** A global `APP_GUARD` can't be disabled with `overrideGuard()`. Overriding the underlying `ThrottlerStorage` (report zero hits) is the reliable lever. When an override "does nothing," check what layer actually holds the behavior.
- **Defaults + targeted overrides is a clean pattern.** A lenient global cap as a safety net, tightened on the two abuse-prone routes, beats one blanket number — and mirrors how validation/guards already compose.
- **Deterministic beats lucky for timing tests.** Each e2e file gets its own throttler state and makes an exact request count inside the window, so the 429 test is deterministic — ran it twice to be sure, no flakiness.

## 2026-07-27 — Phase 8: Password reset

- **Consolidation beats novelty.** This whole flow reused four earlier patterns (token+email, bcrypt, session revocation, deterministic hashing). Building something real from parts you already understand cements them far better than piling on new concepts.
- **Sometimes secure means telling the user less.** `forgot-password` returns 200 for *any* email so attackers can't enumerate accounts. The "unhelpful" response is the correct one.
- **Store the token hashed, even for short-lived tokens.** The reset token lives as SHA-256 in the DB (stricter than Phase 3's raw verification token), so a database leak doesn't hand out working reset links.
- **Single-use is a property to test, not assume.** Clearing the token on success makes it single-use; an explicit "reuse → 400" test proves it rather than trusting the code reads that way.
- **Reset should nuke sessions.** Changing the password clears `refreshTokenHash` too — a compromised account's existing sessions die on reset.

## 2026-07-27 — Phase 7: Auth hardening (refresh tokens)

- **A test caught a subtle real bug.** Two refresh tokens signed in the same second were byte-identical (`{sub}` + `iat` + secret), so rotation silently no-op'd. The "reuse old token → 401" test failed and exposed it; a random `jti` fixed it. Without that test, rotation would have looked fine and been broken.
- **Pick the hash for the job.** Passwords use salted bcrypt (never compared by equality); refresh tokens use deterministic SHA-256 so we *can* compare/rotate. Same word, "hash," opposite requirements.
- **Rotation + a stored hash = revocability.** Because the server remembers only the *current* refresh hash, logout (clear it) and reuse-detection (mismatch → 401) both fall out naturally.
- **Separate secrets separate concerns.** Signing refresh tokens with a different secret means an access token can't be replayed at `/auth/refresh` — proven with a dedicated test.
- **Short access + long refresh is a deliberate trade.** Logout revokes the refresh token immediately, but an already-issued access token stays valid until it expires (15m). That's the accepted cost of stateless access tokens.

## 2026-07-27 — Phase 6: Authorization (RBAC)

- **Authentication ≠ authorization.** Phase 5 proved *who you are*; Phase 6 decides *what you may do*. Two separate guards make the distinction concrete: one verifies the token, others check role and tenancy.
- **Guards compose, and order matters.** `JwtAuthGuard` must run first (it populates `req.user`); tenancy and role guards depend on that. NestJS runs `@UseGuards(a, b, c)` in order.
- **Tenancy changes error semantics.** Once "you can only touch your own account" is enforced, a request for someone else's (or a non-existent) account returns 403, not 404 — you must not reveal whether other tenants exist. The old 404 path became unreachable on those routes.
- **Reusable machinery beats per-route logic.** A `@Roles()` decorator + guards mean protecting the next endpoint is one line, and the authorization rules live in one place, not scattered in controllers.
- **Sharing providers across modules is explicit.** Guards used by `UsersController` had to be *exported* from `AuthModule` (with `JwtModule`) and that module *imported* by `UsersModule` — DI doesn't leak across module boundaries by default.
- **A clean audit needs no invented test.** Coverage was already strong; the honest outcome was PASS with no changes, not a ritual test.

## 2026-07-25 — Phase 5: Authentication (JWT)

- **Order of checks is a security decision.** Validating credentials *before* the verified-status check means a wrong password can't reveal whether an account exists. The 401 stays generic; the 403 only appears once creds are proven.
- **Guard the sensitive field at the query, and prove it.** `passwordHash` is omitted from every returned query; the login query that must read it never returns the row. An e2e test asserts `/auth/me` has no `passwordHash`.
- **Test the branch, not just the feature.** "Wrong password" and "unknown email" both 401, but the "user exists with no password" branch was separately untested — audit added it.
- **Transparency over idiom (for learning).** A ~15-line custom guard made JWT verification legible in a way Passport's strategies would have hidden.
- **New-tooling type friction is routine now.** `isolatedModules` forced `import type` on a decorated param; `@nestjs/jwt`'s `expiresIn` string type pushed us to seconds. Read the compiler; adjust.
- **This is learning-grade auth.** Solid fundamentals, but production needs refresh tokens, rate limiting, password reset, and a real secret — all explicitly deferred, not forgotten.

## 2026-07-25 — Phase 4: User management (relations)

- **Relations are just a foreign key + a convention.** A `User.accountId` pointing at `Account.id` is the whole idea; Prisma's relation field and `include`/nested-create are conveniences on top. Demystified once you see the column.
- **Nested create = atomicity for free.** `account.create({ data: { …, users: { create: {…} } } })` makes the account and its owner in one transaction — no half-created state if one part fails.
- **`onDelete: Cascade` is a decision, not a default.** We chose it so deleting an account cleans up its users; without it, the FK would block the delete. Test the behavior you rely on (added a cascade e2e test during audit).
- **Extract the third time you'd copy.** `isUniqueViolation` was about to be duplicated in a second service, so it moved to a shared util — the right moment, not sooner (YAGNI) and not later (DRY debt).
- **Additive migrations are painless.** Adding a brand-new table needed no data reset/consent — unlike Phase 3's required-column-on-existing-rows.

## 2026-07-25 — Phase 3: Account signup & verification

- **Migrations against existing data need a plan.** Adding a required, unique column can't run on a populated table. In dev, resetting is fine (with consent); in prod you'd add-with-default or backfill in steps. The safety prompt is a feature, not an obstacle.
- **Tooling assumes a human.** Prisma 7's `migrate dev` demands a TTY, so it fails for an agent/CI. `migrate diff` → write the SQL file → `migrate deploy` is the non-interactive path. Know the deploy-time commands, not just the dev ones.
- **Route order is behavior.** `GET /accounts/verify` had to precede `GET /accounts/:id`, or the framework treats "verify" as an id. Static before dynamic.
- **Guard sensitive fields at the query, not by remembering.** Prisma `omit` strips the verification token from every response by construction, so no endpoint can accidentally leak it.
- **Isolate tests from external services.** Overriding `MailService` with a stub kept the e2e suite fast and independent of Mailpit; the real email path was proven separately with a live run.
- **See it to believe it.** Watching the activation email land in Mailpit and the account flip to ACTIVE made the whole abstract flow concrete.

## 2026-07-24 — Phase 2: Validation & finish CRUD

- **Where you register matters as much as what you register.** A `ValidationPipe` in `main.ts` never ran in e2e tests (they skip `main.ts`). Moving it to an `APP_PIPE` provider made test and production behavior identical. Prefer DI-registered cross-cutting concerns over imperative setup in `main.ts`.
- **Delete the code a new tool makes redundant.** Once the global pipe enforced "name required", the manual `if (!name)` check was dead weight — removed it. New abstractions should retire the old thing, not sit beside it.
- **Reuse existing methods for consistency.** `update`/`remove` both call the existing `findOne()` for their 404, so "not found" behaves identically across every verb — no duplicated existence check.
- **Some tests pass for the wrong reason at RED.** The "404 on unknown id for PATCH/DELETE" tests passed before the routes existed (Nest 404s unknown routes). They only became *meaningful* once the routes existed and still returned 404. Watch what a green actually proves.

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
