# Plan: Phase 15 — Pipeline querying (filter, sort, paginate)

**Date:** 2026-07-29 · **Branch:** `phase-15-pipeline-query` · **Decisions:** `.agent/decisions.log` (Phase 15 entries)

## Design summary

Phase 14 can produce AI scores but nothing can **sort by** them: `GET /jobs/:jobId/candidates`
returns every application ordered by `createdAt`, so on a real pipeline a 96 and a 0 are
interleaved. The data exists and is currently unusable. This phase makes it usable.

No AI calls, no spend — the first non-AI phase in three. The PDF asks for exactly this under
*"Candidate filters in Job"* (filter by stage, by matching score, by date applied) and
*"Paginated job list"*.

- **Endpoint:** extend the existing `GET /jobs/:jobId/candidates` with query parameters rather than
  adding a parallel "search" route. Same tenancy, same handler.
- **Query params** (all optional, all validated):
  | Param | Values | Default |
  |---|---|---|
  | `sortBy` | `aiScore` \| `createdAt` \| `stage` | `createdAt` |
  | `order` | `asc` \| `desc` | `desc` |
  | `stage` | any `ApplicationStage` | — (no filter) |
  | `minScore` | integer 0–100 | — |
  | `scored` | `true` \| `false` | — |
  | `limit` | integer 1–100 | `20` |
  | `offset` | integer ≥ 0 | `0` |
- **`sortBy` is an allow-list, not a passthrough.** Interpolating a caller-supplied column name
  into an ORDER BY is how injection bugs happen; an enum means unknown values are rejected as 400
  before reaching Prisma.
- **Unscored candidates sort LAST regardless of direction.** `aiScore` is nullable, and Postgres
  defaults to NULLS FIRST for `DESC` — so the naive implementation puts every unscored candidate
  above the 96. Prisma's `orderBy: { aiScore: { sort: 'desc', nulls: 'last' } }` fixes it, and it
  must be asserted in **both** directions.

### Breaking change: the response becomes an envelope

Pagination needs a total, and a bare JSON array has nowhere to put one. So:

```
before:  [ {...}, {...} ]
after:   { data: [ {...}, {...} ], total: 42, limit: 20, offset: 0 }
```

`total` is the count matching the **filters**, ignoring `limit`/`offset` — that's what a client
needs to render "showing 20 of 42" and page controls.

This breaks the Phase 12 endpoint's shape. It is the right moment to do it: the only consumers are
our own tests (4 call sites), because the React app is still a disconnected mock. Deferring the
change would mean breaking it later with real consumers attached. Alternatives rejected: an
`X-Total-Count` header (hides part of the payload in metadata, awkward to consume) and a separate
paginated route (two endpoints doing one job, drifting apart).

- **OUT of scope:** paginating `GET /jobs` and `GET /candidates` (same pattern, own slice —
  doing one endpoint properly beats three half-done), free-text search, cursor pagination,
  saved filters.

## Blocks & chunks

### Block 1 — Query DTO + service (TDD)
- [ ] 1.1 **RED:** `test/pipeline-query.e2e-spec.ts` — default envelope shape and defaults
      (`limit` 20, `offset` 0, `createdAt desc`); sort by `aiScore` desc **and** asc with unscored
      rows last in both; filter by `stage`; `minScore` boundary (a candidate scoring exactly the
      minimum is included); `scored=true` / `scored=false`; `limit`+`offset` slice correctly while
      `total` stays the unpaginated count; combined filter+sort+page; invalid `sortBy`, `order`,
      `limit=0`, `limit=101`, `minScore=101`, non-numeric `limit` → 400; unknown query param →
      400; another account's job → 404; no token → 401. Watch them fail.
- [ ] 1.2 **GREEN:** `dto/list-applications.dto.ts` (`@IsOptional` + `@IsIn`/`@IsEnum` +
      `@Type(() => Number)` + `@Min`/`@Max`); `ApplicationsService.list` builds `where`,
      `orderBy` (with `nulls: 'last'` for the nullable score) and `skip`/`take`, and returns the
      envelope via `$transaction([findMany, count])` so the page and its total are consistent.
- [ ] 1.3 **REFACTOR:** update the 4 existing call sites that read a bare array; keep green.

### Block 2 — Verify & document
- [ ] 2.1 Full suite green (`--runInBand`), 0 regressions; lint + typecheck clean.
- [ ] 2.2 Live test: link several candidates, score some and leave others unscored, then confirm
      `?sortBy=aiScore&order=desc` really returns 96 → 20 → 0 → unscored, and that filters and
      paging behave against real data.
- [ ] 2.3 Update roadmap, history, decisions, gotchas. Commit atomically, push.

## Risks / gotchas

- **Query strings are strings.** `?limit=20` arrives as `"20"`, so `@IsInt()` fails without
  `@Type(() => Number)` from class-transformer. This is the classic query-DTO trap and the most
  likely thing to burn time here.
- **`forbidNonWhitelisted` applies to queries too** — a typo like `?sortby=aiScore` becomes a 400
  rather than being silently ignored. That's the behaviour we want, but it must be tested so the
  strictness is deliberate rather than accidental.
- **NULLS ordering is the real trap** (see above): easy to write, easy to get backwards, and it
  makes the feature look broken precisely on the rows that matter most.
- **`total` must ignore pagination but respect filters.** Counting the whole pipeline, or counting
  only the current page, are both wrong and both look plausible in a passing test unless the
  fixture has more rows than one page.
- Fixtures need ≥ 3 candidates with distinct scores plus at least one unscored row; the AI provider
  is faked, so scores are set through the scoring endpoint with a scripted fake, not by hand-writing
  DB rows (keeps the test honest about how scores actually arrive).
