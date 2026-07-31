# Plan: Phase 17 — Bulk scoring on a queue (Redis + BullMQ)

**Date:** 2026-07-30 · **Branch:** `phase-17-bulk-scoring` · **Decisions:** `.agent/decisions.log` (Phase 17 entries)

## Design summary

Score a whole pipeline in one request. This is the phase the last two were setting up:

- Phase 15 gave ranking, so bulk results are actually usable.
- Phase 16 gave quotas, so bulk cannot silently burn a fortune.
- Phase 13/14 measured **~3–8.5s per model call**, which is what makes synchronous fan-out
  impossible: 200 candidates ≈ 28 minutes inside one HTTP request. This is the honest trigger for a
  queue that I have been deferring since Phase 13 rather than building speculatively.

The PDF's stack names **Redis + BullMQ** ("Messaging, scheduler - BullQ for initial, Kafka later"),
and its microservice list has "AI Workers: Long-running workers for tasks like bulk resume parsing,
sourcing, and scoring". This is that, at one-service scale.

- **Request → 202, not 200.** `POST /jobs/:jobId/candidates/score-all` enqueues one queue job per
  candidate and immediately returns `202 Accepted` with `{ batchId, queued }`. 202 is precisely the
  "accepted for processing, not finished" signal.
- **Progress:** `GET /jobs/:jobId/scoring-batches/:batchId` → `{ status, total, completed, failed }`.
- **Batch state lives in Postgres, not Redis.** A `ScoringBatch` row survives a Redis flush,
  restart, or eviction; Redis holds the work, Postgres holds the record. Querying BullMQ for
  per-job states would tie our API's durability to a cache's retention policy.
- **Counters are incremented atomically** with Prisma's `{ increment: 1 }`, which compiles to
  `SET completed = completed + 1` — safe under concurrent workers. Worth contrasting with Phase 16:
  a bare increment was never the problem there, the *conditional* (`used < limit`) was, and that is
  what forced raw SQL. Here there is no condition, so the query builder suffices.
- **Worker runs in-process** for now, registered with `@nestjs/bullmq`. Splitting it into a separate
  deployable is a real concern, but it is a *deployment* change, not a design change — the queue
  boundary is already the seam that makes it possible.
- **Concurrency capped** (5 at a time) so a large batch neither stampedes the provider nor sits
  perfectly serial.
- **Default `onlyUnscored=true`.** Bulk-scoring a pipeline should not re-spend credits on
  candidates that already have a score; `?rescore=true` opts back in.

### Credits: reserved per item, not up-front

Each queue job reserves its own credit through the **existing** Phase 16 `reserve()`. An item that
hits an exhausted quota is marked `failed` and the batch carries on.

The alternative — reserving all N up-front — was rejected: it needs an atomic multi-credit claim
(a different SQL guard), and it must then refund the remainder on every partial failure, which is
more moving parts for a worse outcome. The accepted cost is that enqueuing 200 items with 5 credits
left produces 5 successes and 195 failures rather than an up-front rejection; the batch record makes
that visible, and the endpoint still rejects immediately when the balance is already zero so the
common case gives fast feedback.

- **OUT of scope:** a separate worker process/deployable, retries with backoff tuning, cancelling a
  running batch, websockets/SSE progress push (polling is enough at this size), Kafka.

## Blocks & chunks

### Block 1 — Infrastructure
- [ ] 1.1 `redis:7-alpine` service in `docker-compose.yml` (+ healthcheck, `REDIS_PORT` env).
- [ ] 1.2 `npm i @nestjs/bullmq bullmq`; `REDIS_HOST`/`REDIS_PORT` in `.env.example`.
- [ ] 1.3 `ScoringBatch` model (`id`, `jobId` FK cascade, `total`, `completed`, `failed`,
      `status`, timestamps) + additive migration + `generate`.

### Block 2 — Bulk scoring (TDD)
- [ ] 2.1 **RED:** `test/bulk-scoring.e2e-spec.ts` against real Redis — enqueue returns **202** with
      `batchId` and `queued`; polling reaches `COMPLETED` with every candidate scored and visible
      via the Phase 15 ranked list; `onlyUnscored` skips already-scored rows by default and
      `rescore=true` includes them; an empty pipeline returns a batch with `total: 0`; a per-item
      provider failure marks `failed` **without** killing the rest of the batch; per-item credit
      exhaustion marks items failed rather than crashing; another account's job → 404; no token →
      401; another account cannot read the batch → 404. Watch them fail.
- [ ] 2.2 **GREEN:** `ScoringQueueModule` (BullMQ registration), `scoring.processor.ts` (worker →
      `AiService.scoreCandidate`, then atomic counter update), `POST .../score-all`,
      `GET .../scoring-batches/:batchId`.
- [ ] 2.3 **REFACTOR:** keep green; make sure a worker failure updates the batch and never leaves
      it stuck in `RUNNING`.

### Block 3 — Verify & document
- [ ] 3.1 Full suite green (`--runInBand`), 0 regressions; lint + typecheck clean.
- [ ] 3.2 Live: bulk-score a real pipeline against Gemini, poll progress to completion, then confirm
      `?sortBy=aiScore&order=desc` reflects the new scores.
- [ ] 3.3 Update roadmap, history, decisions, gotchas, `DEV_SETUP.md` (Redis is now required).
      Commit atomically, push.

## Risks / gotchas

- **Tests now need Redis running**, not just Postgres. `docker compose up` must bring up all three,
  and `DEV_SETUP.md` has to say so or the suite fails confusingly on a fresh clone.
- **Async tests must poll, not sleep.** A fixed `setTimeout` is flaky under load. Poll the batch
  endpoint until terminal with a bounded timeout, and fail loudly on timeout.
- **BullMQ connections keep the process alive.** Queues and workers must be closed on shutdown or
  Jest hangs after the suite ("did not exit one second after test run completed"). Nest's
  `@nestjs/bullmq` handles this via lifecycle hooks *if* the module is torn down — `app.close()` in
  `afterAll` is doing real work here.
- **One Redis, many test runs.** Use a distinct queue name or clear on boot so a previous run's
  stuck jobs cannot leak into this one.
- **A worker throwing must still record the failure.** If the processor throws before updating the
  batch, the batch never reaches a terminal state and the poll loop times out — record failures in a
  `finally`-shaped path.
- **The provider is faked in tests**, so worker jobs finish in milliseconds; this tests the
  *plumbing*, not the latency. The live test is what exercises real timing.
