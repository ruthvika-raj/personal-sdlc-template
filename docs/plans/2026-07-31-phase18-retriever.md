# Plan: Phase 18 — The retriever (embeddings + PgVector similarity search)

**Date:** 2026-07-31 · **Branch:** `phase-18-retriever` · **Decisions:** `.agent/decisions.log` (Phase 18 entries)

## Design summary

The first slice of the marquee feature: `RecSys_Architecture.pdf`'s **retriever → ranker →
business ranking**, and the PDF's AI flow #2 (*"Job → Candidate recommendation"*).

This phase builds the **retriever only**: embed every candidate, store the vector in Postgres via
pgvector, and answer "who in this account looks most like this job?" with a cosine-similarity
search. Reranking the retrieved set with the LLM scorer from Phase 14 is Phase 19; business ranking
is after that.

Every prerequisite has been quietly accumulating:

- `pgvector/pgvector:pg16` has been the Docker image since **Phase 0**, chosen for exactly this.
- Candidates carry `headline` + `skills[]` (Phase 11) — text worth embedding.
- The Phase 17 queue means backfilling thousands of embeddings never blocks a request.

### Key choices

- **Model: `gemini-embedding-2`, truncated to 768 dimensions.** It emits 3072 by default and
  supports Matryoshka truncation to 768/1536/3072 without meaningful quality loss. 768 keeps the
  column and the HNSW index small, which matters far more at this scale than the last few points of
  recall. Verified against Google's docs on 2026-07-31 rather than recalled — model ids have
  already gone stale on this project once.
- **Prisma cannot type a vector.** The column is `Unsupported("vector(768)")?`, which means Prisma
  can neither read nor write it through the query builder — both the write and the similarity search
  use `$queryRaw`/`$executeRaw`. This is the project's *second* justified drop to SQL, and for the
  same reason as Phase 16: the ORM genuinely cannot express it.
- **Cosine distance (`<=>`)**, not L2 (`<->`). Embeddings encode direction, not magnitude; two
  identical-topic texts of very different lengths should still match. Similarity is `1 - distance`.
- **HNSW index** with `vector_cosine_ops`. At a few hundred rows a sequential scan is fine, so this
  is not a performance necessity yet — it is here because the index has to exist *before* the table
  is large, and building it now is free.
- **Embeddings do NOT consume AI credits.** They are generated automatically whenever a candidate is
  created or updated, so charging for them would make ordinary CRUD cost the customer AI credits.
  Credits price the *user-facing* AI features (descriptions, scores). Embeddings are infrastructure.
- **Account-scoped, always.** The similarity query filters by `accountId` **inside the SQL**, not
  after ranking — otherwise a nearest-neighbour search would happily surface another tenant's
  candidates. This is the single highest-risk line in the phase.

### Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/jobs/:jobId/recommendations?limit=` | Top candidates by similarity to the job text |
| `POST` | `/candidates/embed-all` | Backfill embeddings for the account (202 + batch, reusing Phase 17) |

Candidates already linked to the job are excluded by default (`?includeLinked=true` opts in) — the
point of a recommendation is to surface someone you *haven't* already added.

- **OUT of scope:** reranking with the LLM (Phase 19), business ranking rules, embedding job
  descriptions for job→job similarity, the universal/central candidate store, hybrid keyword+vector
  search, ANN tuning.

## Blocks & chunks

### Block 1 — Schema & extension
- [x] 1.1 Migration: `CREATE EXTENSION IF NOT EXISTS vector;`, `Candidate.embedding vector(768)`,
      `embeddingModel text`, `embeddedAt timestamptz`, plus an HNSW index using
      `vector_cosine_ops`. `migrate diff` will **not** emit the CREATE EXTENSION or the index, so
      the generated SQL is hand-edited — and the schema keeps the column as
      `Unsupported("vector(768)")?` so Prisma stays aware of it without trying to type it.

### Block 2 — Embedding pipeline (TDD)
- [x] 2.1 **RED:** `test/recommendations.e2e-spec.ts` — creating a candidate enqueues an embedding
      and the row ends up embedded; `POST /candidates/embed-all` backfills existing rows and
      reports a batch; `GET /jobs/:jobId/recommendations` orders candidates by similarity to the
      job text (fake provider returns crafted vectors so the expected order is deterministic);
      unembedded candidates are excluded; **another account's candidates never appear**; candidates
      already in the pipeline are excluded by default and included with `?includeLinked=true`;
      `limit` respected and validated; unknown job → 404; no token → 401.
- [x] 2.2 **GREEN:** `embed()` as a third method on `AiProvider` (+ fake); `GeminiProvider.embed`
      via `ai.models.embedContent` with `outputDimensionality: 768`; an embedding queue job;
      auto-enqueue on candidate create/update; `RecommendationsService` with the raw cosine query;
      controller routes.
- [x] 2.3 **REFACTOR:** keep green; make sure a failed embedding leaves the candidate usable
      (embedding is optional metadata, not a blocker for CRUD).

### Block 3 — Verify & document
- [x] 3.1 Full suite green (`--runInBand`), 0 regressions; lint + typecheck clean.
- [x] 3.2 Live: create a varied candidate pool, embed against the real API, then confirm
      recommendations for a Kubernetes job actually surface the infrastructure people and not the
      designer — and that a second account sees none of them.
- [x] 3.3 Update roadmap, history, decisions, gotchas. Commit atomically, push.

## Risks / gotchas

- **Tenancy leak is the danger here.** A vector search is "nearest overall" by nature; the
  `accountId` filter must be in the WHERE clause of the raw query. There is a dedicated test for
  this, and it is the one that matters most.
- **`migrate diff` won't generate `CREATE EXTENSION` or the HNSW index** — both are hand-written
  into the migration. Forgetting the extension makes the whole migration fail on a fresh database.
- **Prisma Studio cannot display tables with vector columns** (deserialization error). Expected, not
  a bug.
- **Dimension must match exactly.** `vector(768)` rejects a 3072-length array at insert time, so the
  provider must be pinned to `outputDimensionality: 768`; a silent model default change would break
  every write.
- **`$queryRaw` returns raw rows, not Prisma entities** — no relations, and field names come back
  exactly as the SQL aliases them. Map to a DTO deliberately rather than assuming Prisma shapes.
- **A vector literal is not a parameter Prisma understands** — it is passed as a string like
  `'[0.1,0.2,...]'` and cast with `::vector`. Build it from a number array, never from user input.
- **The fake provider must return deterministic vectors** or the ordering assertions are
  meaningless; craft simple orthogonal-ish vectors so expected ranking is obvious by construction.
