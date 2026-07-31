# rATS — Developer Setup (Foundations)

How to run the rATS (HireQ) backend and its local database on your machine.
This covers the **Foundations** phase: a NestJS backend with a `/health` endpoint,
plus a Postgres database defined in Docker (not yet connected to the app).

> Design & plan for this phase:
> - PRD: `docs/plans/2026-07-22-foundations-design.md`
> - Plan: `docs/plans/2026-07-22-foundations.md`

---

## 1. Prerequisites

| Tool | Version used | Notes |
|------|--------------|-------|
| Node.js | v25 (any ≥ 20 should work) | JavaScript/TypeScript runtime |
| npm | 11+ | Comes with Node |
| Docker Desktop | 29+ | Runs Postgres in a container — [install](https://www.docker.com/products/docker-desktop/) |
| git | any | Version control |

Check with: `node -v && npm -v && docker --version && git --version`

---

## 2. Run the backend

```bash
cd apps/backend
npm install          # first time only
npm run start:dev    # starts the server with auto-reload
```

Then open <http://localhost:3000/health> — you should see:

```json
{ "status": "ok" }
```

> Note: `npm run start:prod` runs the *compiled* app and needs `npm run build` first.
> For local development use `npm run start:dev` (or `npm run start`).

Stop the server with `Ctrl-C`.

---

## 3. Run the tests

```bash
cd apps/backend
npm test             # unit tests (Jest)
npm run test:e2e     # endpoint tests (supertest) — includes GET /health
```

All suites should be green.

---

## 4. The database (Postgres via Docker)

The database is **defined** now but **not yet used by the app** (that comes in the next phase).

```bash
# from the repo root:
cp .env.example .env      # first time only — creates your local env file

docker compose up -d      # start Postgres in the background
docker compose ps         # confirm it shows "healthy"
docker compose stop       # stop it (keeps your data)
docker compose down       # stop AND remove the container (data volume kept)
docker compose down -v    # also wipe the data volume (clean slate)
```

Connect to it directly (optional):

```bash
docker exec -it rats-postgres psql -U rats -d rats
```

The image is `pgvector/pgvector:pg16` — Postgres 16 with the **pgvector** extension
pre-installed, ready for the AI/embeddings work in later phases.

### Prisma (ORM) — Phase 1+

The backend talks to Postgres through **Prisma**. Connection string lives in
`apps/backend/.env` as `DATABASE_URL` (git-ignored; points at the Docker Postgres, port 5544).

```bash
cd apps/backend
npx prisma generate                       # regenerate the typed client (also runs on npm install)
npx prisma migrate dev --name <change>    # create + apply a migration after editing schema.prisma
npx prisma studio                         # optional: browse the DB in a GUI
```

The data model lives in `apps/backend/prisma/schema.prisma`. Migrations are in
`apps/backend/prisma/migrations/` (committed).

> **Tests need the database running.** The e2e tests hit real Postgres, so
> `docker compose up -d` must be running before `npm run test:e2e`.
> (Prisma 7 note: tests run under `NODE_OPTIONS=--experimental-vm-modules` — already baked into the npm scripts — because Prisma's query compiler loads via dynamic import.)

### Mail (Mailpit) — Phase 3+

Signup sends an activation email. In dev we use **Mailpit** (a fake local mail server in Docker):
`docker compose up -d` starts it alongside Postgres.

- **Web inbox:** <http://localhost:8025> — every "sent" email lands here (nothing leaves your machine).
- **SMTP:** `localhost:1025` — the app sends here (configured via `MAIL_HOST`/`MAIL_PORT` in `.env`).

Try it: `POST /accounts/signup { "name": "...", "email": "you@example.com" }`, then open the inbox
and click the activation link → the account flips from `PENDING` to `ACTIVE`.

> The e2e tests **stub the mailer** (they don't need Mailpit running), but they do need Postgres.

### Queue (Redis + BullMQ) — Phase 17+

Bulk AI scoring runs as background jobs on a **BullMQ** queue backed by **Redis**.
`docker compose up -d` starts Redis alongside Postgres and Mailpit.

- Redis holds the **work** (queued jobs); Postgres holds the **record** (the `ScoringBatch` row),
  so a Redis flush or restart cannot erase the history of what was run.
- `POST /jobs/:jobId/candidates/score-all` returns **202** immediately with a `batchId`; poll
  `GET /jobs/:jobId/scoring-batches/:batchId` for progress.

> **The e2e tests need Redis running**, not just Postgres — the bulk-scoring suite exercises a real
> queue and a real worker. If `npm run test:e2e` fails with connection errors, check
> `docker compose ps` shows **redis** as well as **postgres**.

---

## 5. Ports & config

| Service | Default port | Override |
|---------|--------------|----------|
| Backend (NestJS) | 3000 | — |
| Postgres | 5432 (we use **5544**) | set `POSTGRES_PORT` in `.env` |
| Mailpit | 1025 SMTP / 8025 web | `MAILPIT_SMTP_PORT` / `MAILPIT_UI_PORT` |
| Redis | 6379 (we use **6399**) | set `REDIS_PORT` in `.env` |

**Port already in use?** If you already run Postgres or Redis natively, Docker fails to start with
`Bind for 0.0.0.0:<port> failed: port is already allocated`. Both have hit this on a dev machine, so
the compose defaults are already shifted off the standard ports: Postgres on **5544** and Redis on
**6399**. If those clash too, set `POSTGRES_PORT` / `REDIS_PORT` in `.env` and
`docker compose up -d` again.

Secrets live in `.env` (git-ignored). Never commit real credentials.
