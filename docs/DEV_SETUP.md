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

---

## 5. Ports & config

| Service | Default port | Override |
|---------|--------------|----------|
| Backend (NestJS) | 3000 | — |
| Postgres | 5432 | set `POSTGRES_PORT` in `.env` |

**Port already in use?** If you already run Postgres locally on 5432, Docker will
fail to start with `Bind for 0.0.0.0:5432 failed: port is already allocated`.
Fix: set a free port in `.env`, e.g. `POSTGRES_PORT=5544`, then `docker compose up -d` again.

Secrets live in `.env` (git-ignored). Never commit real credentials.
