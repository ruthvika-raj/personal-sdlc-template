# Plan: Phase 14 — AI match scoring (candidate ↔ job)

**Date:** 2026-07-29 · **Branch:** `phase-14-ai-match-scoring` · **Decisions:** `.agent/decisions.log` (Phase 14 entries)

## Design summary

The design's AI flow #5: score how well a candidate fits a job. The score is a property of the
**pair**, so it lives on the `Application` row created in Phase 12 — not on the Job and not on the
Candidate.

This is the first phase that **reuses** both seams built earlier, which is the point: if the
Phase 13 port was designed right, adding a second AI capability should require no new plumbing.

- **Port:** add `scoreCandidate(input) → { score, reasoning }` as a second method on the existing
  `AiProvider` interface. `GeminiProvider` implements it; the e2e fake implements it. No new
  module, no new DI wiring — that reuse is the evidence the abstraction earned its keep.
- **Schema (additive):** `Application.aiScore Int?`, `aiReasoning String?`, `aiScoredAt DateTime?`,
  `aiModel String?`. All nullable, so every existing row stays valid and no backfill is needed.
  `aiModel` records *which* model produced the score, so results stay interpretable when the model
  id changes (it already went stale once — see Phase 13).
- **Endpoint (auth, token-scoped):**
  - `POST /jobs/:jobId/candidates/:candidateId/score` → `200` with the updated application
- **Re-scoring:** calling it again overwrites and refreshes `aiScoredAt`. Scores go stale whenever
  the job description or candidate profile changes; rather than track invalidation, we make
  re-scoring cheap and record *when* the score was taken so a caller can judge staleness.
- **Bounded output:** `score` must be an integer 0–100. A model that returns `"high"`, `120`, or
  `null` is a contract violation → **502**, exactly like Phase 13's malformed-shape path.
- **OUT of scope:** auto-scoring on link (see below), bulk/batch scoring, ranking or sorting
  candidates by score, embeddings/PgVector, credit limits.

### Deliberate divergence from the PDF

The PDF specifies *"Job → Add candidates → Generates AI scoring once added"* — automatic on link.
We are **not** doing that this phase. Phase 13 measured a model call at **~8.5s**, and
`POST /jobs/:jobId/candidates` is currently a ~50ms database write. Auto-scoring would:

- make linking a candidate take ~8.5s,
- make linking **fail** whenever Gemini is down (or force a silent-failure path that hides it),
- change the semantics and tests of a Phase 12 endpoint that is currently correct.

The PDF's behaviour is right as a *product* goal; it needs the BullMQ queue underneath it first.
Scoring on demand now keeps the write path fast and honest, and the auto-trigger becomes a
one-line enqueue once the queue exists.

## Blocks & chunks

### Block 1 — Schema
- [ ] 1.1 Add the four nullable AI columns to `Application`. Additive migration via
      `migrate diff --from-config-datasource` + `migrate deploy` (`migrate dev` needs a TTY —
      `.agent/gotchas.md`), then `generate`.

### Block 2 — Scoring (TDD)
- [ ] 2.1 **RED:** `test/scoring.e2e-spec.ts` — score returns 0–100 + reasoning and **persists**
      (verified by re-reading via `GET /jobs/:jobId/candidates`); provider receives job title +
      description and candidate name/headline/skills; re-score overwrites and moves `aiScoredAt`;
      candidate linked to another account's job → 404; candidate not linked to this job → 404;
      unknown job → 404; no token → 401; provider throws → 503; model returns `score: 150` → 502;
      model returns `score: "high"` → 502. Watch them fail.
- [ ] 2.2 **GREEN:** extend `ai.types.ts` (`CandidateScoreInput`, `CandidateScore`, bounds guard);
      `GeminiProvider.scoreCandidate` with `responseSchema` (INTEGER score + STRING reasoning);
      `AiService.scoreCandidate` (reuse the Applications tenancy lookup, then persist);
      route on `AiController`.
- [ ] 2.3 **REFACTOR:** the 502/503 mapping is now duplicated between the two AI methods — extract
      one private helper rather than copy-pasting the try/catch.

### Block 3 — Verify & document
- [ ] 3.1 Full e2e suite green (`--runInBand`), 0 regressions; lint + typecheck clean.
- [ ] 3.2 Live smoke test with the real key: create a job + a strong-fit and a weak-fit candidate,
      score both, and confirm the scores actually differentiate rather than both landing ~75.
- [ ] 3.3 Update roadmap + history + decisions. Commit atomically, push.

## Risks / gotchas

- **Tenancy has two hops here.** The application must belong to a job in the caller's account.
  `ApplicationsService.findApplication` already does exactly this — reuse it (export the service)
  rather than writing a third copy of the scoping query.
- **Score must be validated at runtime, not just typed.** `score: 150` type-checks fine as
  `number`. The guard has to check integer-ness and the 0–100 range, or bad data reaches the DB.
- **A plausible-looking score is the dangerous failure.** Unlike a malformed JD, a wrong score
  looks fine. The live test must compare a strong fit against a weak one — if both score ~75 the
  prompt is not discriminating and the feature is decorative.
- **Don't let scoring failures corrupt the row.** Only write to the Application *after* the score
  validates; a 502/503 must leave the previous score untouched.
- Migration is additive (nullable columns) → no dev-DB reset, no consent needed.
