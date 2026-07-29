# Plan: Phase 13 — AI Assist: generate a job description (first AI workflow)

**Date:** 2026-07-29 · **Branch:** `phase-13-ai-job-description` · **Decisions:** `.agent/decisions.log` (Phase 13 entries)

## Design summary

The first of the design's 9 AI flows: **Create Job → AI Assist**. An authenticated user asks the
backend to draft/polish a job description for one of their jobs; the model returns a polished
description plus inferred keywords. The result is a **suggestion** — it is returned to the caller
and never written to the Job. Accepting it is the existing `PATCH /jobs/:id`.

This slice exists to establish the **AI gateway seam**, not to be clever. Everything later
(scoring, summaries, embeddings) reuses the port introduced here.

- **Port/adapter:** an `AI_PROVIDER` injection token + `AiProvider` interface with one method,
  `generateJobDescription(input) → { enhancedDescription, keywords[] }`. Production binds
  `GeminiProvider`; every e2e test binds a deterministic fake via `overrideProvider`, exactly as
  `MailService` is already faked. **No test ever hits the network or needs a key.**
- **Model:** `gemini-3.6-flash` via `@google/genai`, using structured output
  (`responseMimeType: application/json` + `responseSchema`) so the reply is parseable by
  construction rather than by regex.
- **Prompt inputs:** job `title`, job `description` (may be null), and an optional caller `goal`
  (defaults to "Improve readability and tone"). Mirrors the mock frontend's AI Assist step.
- **Tenancy:** the job is loaded through the same account scoping as every other Job read, so a
  job in another account is a 404 — the model is never invoked for it.
- **Endpoint (auth, token-scoped):**
  - `POST /jobs/:jobId/ai/description  { goal? }` → `200 { enhancedDescription, keywords[] }`
- **OUT of scope:** persisting AI output, credit tracking/limits, async/BullMQ queueing,
  streaming, embeddings/PgVector, and the other 8 AI flows.

### Failure modes (designed up front, per the Iron Law's spirit)

| Condition | Response | Why |
|---|---|---|
| No `GEMINI_API_KEY` configured | `503` | App must still **boot** without a key; only this route degrades. |
| Provider throws / times out | `503` | Upstream dependency down is not our bug — don't emit a 500. |
| Model returns unparseable or schema-violating JSON | `502` | Upstream contract violated; distinct from "upstream unavailable". |
| Job not in caller's account, or missing | `404` | Consistent with Jobs/Candidates/Applications tenancy. |
| `goal` not a string / over 200 chars / unknown body field | `400` | Global `ValidationPipe` (`forbidNonWhitelisted`). |
| No/invalid token | `401` | `JwtAuthGuard`. |

## Blocks & chunks

### Block 1 — Dependency
- [ ] 1.1 `npm i @google/genai` in `apps/backend`. Add `GEMINI_API_KEY` to `.env.example`
      (placeholder only — never the real value).

### Block 2 — AI feature (TDD)
- [ ] 2.1 **RED:** `test/ai.e2e-spec.ts` — generate → 200 with `enhancedDescription` + `keywords[]`;
      fake provider receives the job's title/description and the goal; default goal applied when
      omitted; job from another account → 404; missing job → 404; no token → 401; `goal` too long
      → 400; unknown body field → 400; provider throws → 503; provider returns malformed shape →
      502. Watch every one fail.
- [ ] 2.2 **GREEN:** `ai.types.ts` (`AI_PROVIDER`, `AiProvider`, `JobDescriptionSuggestion`);
      `dto/generate-description.dto.ts` (`goal?` `@IsString` `@MaxLength(200)`);
      `gemini.provider.ts`; `ai.service.ts` (scope job → build prompt input → call port → map
      errors); `ai.controller.ts` (`@Controller('jobs/:jobId/ai')`, `JwtAuthGuard`,
      `@CurrentUser`); `ai.module.ts`; register in `AppModule`.
- [ ] 2.3 **REFACTOR:** keep green; reuse `JobsService.findOne` for scoping rather than a second
      Prisma query.

### Block 3 — Verify & document
- [ ] 3.1 Full e2e suite green (`--runInBand`), 0 regressions.
- [ ] 3.2 Live smoke test with a real key: signup → verify → login → create job → AI assist →
      read the actual generated description.
- [ ] 3.3 Update `PROJECT_ROADMAP.md`, `PROJECT_HISTORY.md`. Fix the stale
      `rATS_system/rATS_system.pdf` path in `CLAUDE.md` (the file is `hireq.pdf`). Commit.

## Risks / gotchas

- **The key must not leak.** `GEMINI_API_KEY` goes in `apps/backend/.env` (already gitignored);
  `.env.example` gets a placeholder only. Never log the key or the raw provider error verbatim.
- **Model IDs drift.** The mock frontend pins `gemini-2.5-flash-latest`, which is outdated; current
  stable is `gemini-3.6-flash`. Verified against Google's model docs on 2026-07-29 — re-check
  rather than trusting either the mock or memory.
- **Don't let the provider be constructed eagerly at boot** when the key is absent, or the whole
  app fails to start and every unrelated e2e suite goes red. Construct lazily / guard in the method.
- **`@google/genai` is ESM-friendly but the backend compiles to CommonJS** — if `import` fails at
  runtime, that's the cause; fall back to a dynamic `import()` inside the provider.
- The e2e suite needs Docker Postgres up, `--runInBand` (already the default script), and the
  `ThrottlerStorage` no-op override; `ai.e2e-spec.ts` follows the same `makeOwner()` scaffold as
  `jobs.e2e-spec.ts`.
- **Roadmap divergence:** `PROJECT_ROADMAP.md` says "Claude/LLM" for this phase. Gemini was chosen
  instead (see decisions log). Roadmap wording updated to match reality.
