# Gotchas

Failure patterns seen in this project, with the "Tell" that signals each.

## Testing

### supertest default import
- **Tell:** `TypeError: request is not a function` in an e2e test.
- **Wrong:** `import * as request from 'supertest';`
- **Right:** `import request from 'supertest';` (and `import { App } from 'supertest/types';`, typing the app `INestApplication<App>`).
- **Rule:** copy the import style from an existing generated test in the same project.

## Tooling / scaffolds

### Empty `.gitignore` from a generator
- **Tell:** `git add <dir> --dry-run` lists thousands of `node_modules/...` paths.
- **Fix:** write/fix `.gitignore` (include `/node_modules`, `/dist`, `.env`) *before* the first commit.

### Docker CLI present, daemon off
- **Tell:** `Cannot connect to the Docker daemon at unix://.../docker.sock. Is the docker daemon running?`
- **Fix:** `docker info >/dev/null 2>&1 || open -a Docker`, then poll `docker info` until it succeeds.

### Host port already allocated
- **Tell:** `Bind for 0.0.0.0:5432 failed: port is already allocated`.
- **Fix:** find the holder with `lsof -nP -iTCP:5432 -sTCP:LISTEN`; set a free port via env (e.g. `POSTGRES_PORT=5544`).

### Running a compiled app before building
- **Tell:** `Cannot find module '.../dist/main'`.
- **Fix:** use `npm run start` / `start:dev`, or run `npm run build` first. `start:prod` needs `dist/`.

## Prisma 7

### Requires a driver adapter
- **Tell:** `PrismaClientInitializationError: PrismaClient was instantiated without any options. A driver adapter is required`.
- **Fix:** `npm i @prisma/adapter-pg`; `new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) })`.

### `.env` not auto-loaded
- **Tell:** `DATABASE_URL` is undefined at runtime/tests.
- **Fix:** Prisma 7 does not auto-load `.env`. Add `import 'dotenv/config'` (or `@nestjs/config`) so the app has it; `prisma.config.ts` already imports it for the CLI.

### WASM query compiler + Jest
- **Tell:** `A dynamic import callback was invoked without --experimental-vm-modules` during `$connect`.
- **Fix:** run Jest with `NODE_OPTIONS=--experimental-vm-modules` (baked into the test scripts). The app runtime is unaffected.

### Generated client uses `.js` import extensions
- **Tell:** Jest: `Cannot find module './enums.js'` from `generated/prisma/client.ts` (though `tsc`/`nest build` succeed).
- **Fix:** add Jest `moduleNameMapper`: `"^(\\.{1,2}/.*)\\.js$": "$1"`.

### Build output path shifts when code lives outside `src/`
- **Tell:** `Cannot find module '.../dist/main.js'`; file is actually at `dist/src/main.js`.
- **Cause:** generating the Prisma client to `apps/backend/generated/` (outside `src/`) changed the compile root.
- **Fix:** point run scripts at `dist/src/main` (or keep generated code out of the TS build root).

### `prisma init` scaffolds agent-skill docs
- **Tell:** `.agents/`, `.windsurf/`, `skills-lock.json` appear after `prisma init`.
- **Fix:** git-ignore them — they're editor/agent docs, not project code.

## Testing

### e2e suites flake under Jest's default parallelism
- **Tell:** each e2e file passes alone, but running all together fails a few (often timeouts) and is very slow.
- **Cause:** Jest runs test files in parallel workers; each spins up a full Nest app + Prisma pool and does heavy bcrypt, saturating CPU/DB connections and tripping the 5s per-test timeout.
- **Fix:** run e2e serially — `jest --config ./test/jest-e2e.json --runInBand`.

## NestJS

### Global APP_GUARD (e.g. ThrottlerGuard) can't be disabled with overrideGuard() in tests
- **Tell:** e2e tests still get `429` even after `.overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })`.
- **Cause:** the guard is registered as `{ provide: APP_GUARD, useClass: ThrottlerGuard }`; `overrideGuard` doesn't reach that instance.
- **Fix:** override the throttler's storage instead — `.overrideProvider(ThrottlerStorage).useValue({ increment: () => ({ totalHits: 0, timeToExpire: 60000, isBlocked: false, timeToBlockExpire: 0 }) })`. Test real throttling in a dedicated suite that doesn't override it.
- **Note:** throttler v6 `ttl` is in **milliseconds**.

### Global ValidationPipe in main.ts doesn't apply in e2e tests
- **Tell:** validation works when running the server, but e2e tests expecting `400` get `201`/`200`.
- **Cause:** e2e tests build the app with `Test.createTestingModule().createNestApplication()`, which never runs `main.ts` — so `app.useGlobalPipes(...)` there is skipped.
- **Fix:** register the pipe as a provider so it lives in the DI container:
  ```ts
  providers: [{ provide: APP_PIPE, useValue: new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }) }]
  ```

### Static route captured by a param route
- **Tell:** `GET /accounts/verify` returns a 404 "Account verify not found" — it's being treated as `GET /accounts/:id` with id="verify".
- **Fix:** declare static routes (`@Get('verify')`) BEFORE param routes (`@Get(':id')`) in the controller.

### Decorated param type + isolatedModules
- **Tell:** build error `TS1272: A type referenced in a decorated signature must be imported with 'import type' ...`.
- **Fix:** import the param's type with `import type { Foo } from '...'` (e.g. `AuthenticatedRequest` used in a `@Req()` param).

### @nestjs/jwt expiresIn string type
- **Tell:** `Type 'string' is not assignable to type 'number | StringValue | undefined'` on `signOptions.expiresIn`.
- **Fix:** pass seconds as a number (`Number(process.env.JWT_EXPIRES_IN_SECONDS ?? 3600)`) instead of a string like `'1h'`.

### Two JWTs signed in the same second are identical
- **Tell:** refresh-token rotation "works" but the new token equals the old one; reuse isn't rejected.
- **Cause:** identical payload (`{sub}`) + same `iat` (second precision) + same secret → identical signature.
- **Fix:** add a unique claim per token, e.g. `jti: randomUUID()`.

### Non-exported return type breaks the build (TS4053)
- **Tell:** `Return type of public method ... has or is using name 'X' ... but cannot be named`.
- **Fix:** `export` the interface/type used as a service method's return type (the controller re-exposes it).

## Prisma 7 (migrations)

### `migrate dev` requires a TTY (fails in non-interactive shells/agents)
- **Tell:** `Prisma Migrate has detected that the environment is non-interactive, which is not supported.` (also with `--create-only`).
- **Fix:** generate the SQL non-interactively and apply with deploy:
  ```bash
  npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script > prisma/migrations/<ts>_name/migration.sql
  npx prisma migrate deploy
  ```
  (Prisma 7 removed `--from-url`; use `--from-config-datasource`.)

### Adding a required column to a table with rows
- **Tell:** `Added the required column ... without a default value. There are N rows ... not possible to execute.`
- **Fix (dev):** empty the table first — `prisma migrate reset` (needs explicit consent; set `PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION`). In prod: add with a default, or backfill in a multi-step migration.

---
Last updated: 2026-07-25

### `prisma migrate diff` flag renamed (Prisma 7): `--to-schema`, not `--to-schema-datamodel`
- **Tell:** `` `--to-schema-datamodel` was removed. Please use `--[from/to]-schema` instead. `` — and if you redirected stdout to a file, you get a **silently empty** `migration.sql`.
- **Fix:** `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script > .../migration.sql`
- **Watch out:** an empty `migration.sql` left behind by a failed attempt makes `rmdir` fail (dir not empty), so the empty migration gets applied as a no-op. Clean up both sides: `rm -rf` the directory **and** `DELETE FROM _prisma_migrations WHERE migration_name='...'`.

### Widening a port interface breaks every existing implementor — including test fakes
- **Tell:** after adding a method to `AiProvider`, `test/ai.e2e-spec.ts` fails to compile.
- **Fix:** expected, not a bug. Add the new member to each fake. Cheap because there is one fake per suite; it is the cost of the abstraction and worth paying.

### `npm run lint` (with `--fix`) while Jest is starting causes phantom test failures
- **Tell:** one unrelated test fails once, then passes on a clean re-run.
- **Fix:** don't overlap them. `lint --fix` rewrites spec files on disk while ts-jest is reading them.

### Sorting a NULLABLE column: Postgres puts NULLS FIRST on DESC
- **Tell:** `?sortBy=aiScore&order=desc` returns every *unscored* row above the highest-scoring one. Looks like the sort is broken; it isn't.
- **Fix:** be explicit — `orderBy: { aiScore: { sort: 'desc', nulls: 'last' } }` in Prisma. Assert it in **both** directions; the ASC case usually looks fine by accident, so a one-direction test passes and hides the bug.
- **Design note:** don't "fix" it by treating NULL as 0 — that conflates "not scored yet" with "scored badly".

### Query-param DTOs: two coercion traps
- **`?limit=20` arrives as the string `"20"`**, so `@IsInt()` rejects it. Add `@Type(() => Number)` from class-transformer (the global ValidationPipe's `transform: true` is not enough on its own).
- **Never `@Type(() => Boolean)` for a boolean query param:** `Boolean("false") === true`, so `?scored=false` silently becomes `true`. Use an explicit `@Transform` mapping only `'true'`/`'false'`, and let anything else fall through to `@IsIn([true,false])` → 400.
- `forbidNonWhitelisted` applies to query params too: `?sortby=x` (wrong case) is a 400, not a silently ignored param. Usually what you want — test it so it's deliberate.

### Quota enforcement: read-check-increment is a race (and it is not subtle)
- **Tell:** a limit of 5 lets far more than 5 concurrent requests through. Measured here: **13 of 15**.
- **Fix:** make the check and the write one statement — `UPDATE "Account" SET "aiCreditsUsed" = "aiCreditsUsed" + 1 WHERE "id" = ${id} AND "aiCreditsUsed" < "aiCreditLimit"`, treating **0 affected rows** as "quota full". No separate read means no window.
- **Why raw SQL:** Prisma's `where` compares a column to a *value*, not to another column, so `aiCreditsUsed < aiCreditLimit` is inexpressible in the query builder. Use the tagged template so inputs stay parameterised.
- **Test it properly:** `Promise.all` over N real requests and assert exactly `limit` successes. Sequential calls pass even with the broken version — the test only has teeth if it actually races.

### `PaymentRequiredException` does not exist in @nestjs/common
- **Tell:** `TypeError: PaymentRequiredException is not a constructor` / `undefined`.
- **Fix:** `throw new HttpException('...', HttpStatus.PAYMENT_REQUIRED)`. Nest ships named exceptions for the common statuses but not 402.

### Our own guards make manual curl testing fiddly
- Login is throttled to **5/min per IP** (Phase 9) — a burst of ad-hoc logins returns 429 and looks like a broken token.
- Login returns **403, not 401**, when the account is still PENDING (Phase 5) — remember the `UPDATE "Account" SET status='ACTIVE'` step, and don't hide its output behind `>/dev/null 2>&1`.
- Access tokens last **15 minutes** (Phase 7), so a multi-step manual test must run in one go or re-login.

### Shared queue + shared mutable fake = cross-test contamination
- **Tell:** an async/queue suite fails intermittently on an assertion about a *previous* test's data (here: "skips already-scored" occasionally saw the wrong score).
- **Cause:** a test enqueued jobs and finished without awaiting them. Its workers were still running — and still reading the shared fake provider — when the next test mutated that fake.
- **Fix:** every test that enqueues must await a terminal state before returning. Do **not** paper over it with `setTimeout`; poll the real status endpoint with a bounded timeout so a genuinely broken worker fails loudly instead of passing after a nap.

### BullMQ keeps the process alive — `app.close()` is load-bearing in tests
- **Tell:** `Jest did not exit one second after the test run completed` / open-handle warnings.
- **Fix:** `await app.close()` in `afterAll`. Nest tears down queue and worker connections through lifecycle hooks, but only if the app is actually closed.

### Redis 6379 is usually already taken (same story as Postgres 5432)
- **Tell:** `Bind for 0.0.0.0:6379 failed: port is already allocated`; `lsof -nP -iTCP:6379 -sTCP:LISTEN` shows a native `redis-server`.
- **Fix:** compose defaults to **6399** for the same reason Postgres defaults to **5544**. Override with `REDIS_PORT` if that clashes too, and keep `REDIS_PORT` in `apps/backend/.env` in sync.

### A stale dev server steals jobs from the test suite (Phase 18)
- **Tell:** queue-backed tests fail with counts that are *short* — `expected completed 3, received 2`
  — while the same suite passes in isolation on some runs. Debug logging shows only *some* of the
  enqueued jobs reaching your worker, and errors you never configured ("AI credit limit reached")
  appearing from nowhere.
- **Cause:** a backend left running from an earlier session (`node dist/src/main`, days old) is still
  connected to the **same Redis and the same Postgres**. BullMQ happily runs **two consumers** on one
  queue, so the stale process wins a share of the jobs, scores them with the *real* provider, and
  increments the batch counters your test is asserting on.
- **Find it:** `ps aux | grep dist/src/main`, then confirm with
  `lsof -p <pid> | grep 6399`. `redis-cli -p 6399 info clients` showing more connections than you
  started is the other tell.
- **Fix:** kill it before running the suite. This is the flip side of the Phase 17 lesson — there the
  contamination was *inside* one process, here it is a whole second process. A queue is shared
  infrastructure, so "my tests are isolated" stops being true the moment anything else is listening.
- **Note:** the tests were never wrong. Do not "fix" green code chasing a phantom regression —
  check what else is connected first.

### Widening the `AiProvider` port breaks every fake — and the *tests still pass*
- **Tell:** `npm run test:e2e` is fully green, but `tsc --noEmit` reports
  `Class 'X' incorrectly implements interface 'AiProvider'` in five spec files.
- **Cause:** adding `embed()` + `embeddingModelId` (Phase 18, as `scoreCandidate` did in Phase 14)
  invalidates every existing implementor. Jest compiles per-file and the missing method is never
  *called* by those suites, so runtime never notices.
- **Fix:** update every fake, and treat **typecheck as a separate gate from the test run** — green
  tests are not evidence the types are sound. Third time this has bitten; each port widening costs
  one edit per existing fake, which is the honest price of a shared interface.
- **Also:** any suite that creates a candidate now triggers an embedding, so *every* suite must bind
  an AI fake — hence the shared `test/fake-ai.provider.ts`. A suite that forgets would make real,
  paid API calls during `npm test`.
