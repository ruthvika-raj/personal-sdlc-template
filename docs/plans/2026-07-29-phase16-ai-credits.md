# Plan: Phase 16 — AI credits (usage tracking + limits)

**Date:** 2026-07-29 · **Branch:** `phase-16-ai-credits` · **Decisions:** `.agent/decisions.log` (Phase 16 entries)

## Design summary

The PDF's *"Credit Tracking and limits"*. Every AI call costs real money, and right now nothing
stops an account from scoring 10,000 candidates. This phase puts a per-account quota in front of
both AI endpoints.

It lands **before** bulk scoring on purpose: bulk scoring is the feature that fires hundreds of
paid calls from one request, so the quota needs to exist first.

- **Where the counter lives:** two columns on `Account` — `aiCreditsUsed Int @default(0)` and
  `aiCreditLimit Int @default(100)`. Not a per-call usage-log table: enforcement needs one number
  it can compare and update atomically. A log table (for the PDF's "AI recruiting insights"
  analytics) is a separate concern and a later slice.
- **No reset window this phase.** Credits are a lifetime counter. Billing periods belong to the
  Subscriptions/billing phase, which does not exist yet — inventing a reset rule now would mean
  guessing at semantics that phase will own.
- **Cost:** 1 credit per AI call, for both `POST /jobs/:id/ai/description` and
  `POST /jobs/:id/candidates/:cid/score`.
- **Visibility:** `GET /ai/credits` → `{ used, limit, remaining }`. A quota you cannot inspect is
  a trap.
- **Exhausted → `402 Payment Required`**, and the provider is never called. 402 rather than 429:
  429 means "you are going too fast, retry later", which is wrong — retrying will not help. 402 is
  the standard "you have run out of paid allowance" signal.

### The concurrency problem (the real content of this phase)

The obvious implementation is wrong:

```ts
const account = await findAccount();            // used = 99, limit = 100
if (account.aiCreditsUsed >= account.aiCreditLimit) throw;
await increment();                              // used = 100
```

Two requests arriving together both read 99, both pass the check, and both increment — final state
101 against a limit of 100. The check and the write must be **one atomic statement**:

```sql
UPDATE "Account"
   SET "aiCreditsUsed" = "aiCreditsUsed" + 1
 WHERE id = $1 AND "aiCreditsUsed" < "aiCreditLimit"
```

Zero rows affected means the quota was already full — no separate read, no window between check and
write. **Prisma cannot express this**, because `where` compares a column to a *value*, not to
another column; so this is the project's first `$executeRaw`, with parameterised input (never string
interpolation). That "drop to SQL when the ORM cannot say it, and only then" judgement is the main
thing this phase teaches.

### Reserve, then refund

A credit is reserved **before** the model call and refunded if the call fails. Charging for a 503 is
user-hostile, and reserving afterwards would let concurrent calls slip past the limit. Refunding is
a compensating action, the same shape as a payment reversal.

- **OUT of scope:** billing periods / resets, plan→limit mapping, an endpoint to change a limit
  (that is billing's job), per-call audit log, per-user (vs per-account) quotas.

## Blocks & chunks

### Block 1 — Schema
- [ ] 1.1 `aiCreditsUsed` + `aiCreditLimit` on `Account`; additive migration
      (`migrate diff --from-config-datasource --to-schema` + `deploy`), then `generate`.

### Block 2 — Credits (TDD)
- [ ] 2.1 **RED:** `test/ai-credits.e2e-spec.ts` — a fresh account reports `used: 0`; a successful
      description consumes 1; a successful score consumes 1; `remaining` decreases; an account at
      its limit gets **402** and the provider is **never called**; a provider 503 **refunds** (used
      returns to its prior value); a 502 (malformed reply) also refunds; a 404 (wrong tenancy)
      consumes nothing; credits are per-account (account A exhausting leaves B untouched);
      **the race test** — fire N concurrent scores at an account with fewer credits than N and
      assert `used` lands exactly on the limit, never above. Watch them fail.
- [ ] 2.2 **GREEN:** `AiCreditsService` (`reserve()` via atomic `$executeRaw` → 402 when 0 rows
      affected; `refund()`; `balance()`); `AiCreditsController` for `GET /ai/credits`; wire
      reserve/refund around the provider call inside `AiService.call()` so both AI features are
      covered in one place.
- [ ] 2.3 **REFACTOR:** keep green; make sure refund cannot itself throw and mask the original
      provider error.

### Block 3 — Verify & document
- [ ] 3.1 Full suite green (`--runInBand`), 0 regressions; lint + typecheck clean.
- [ ] 3.2 Live: check balance, generate a description, watch `used` increment, drop the limit to
      the current usage in SQL, confirm 402, then confirm a forced failure refunds.
- [ ] 3.3 Update roadmap, history, decisions, gotchas. Commit atomically, push.

## Risks / gotchas

- **The race is the whole point, so the test must actually race.** `Promise.all` over N supertest
  requests against one account; asserting only "used === limit" after sequential calls proves
  nothing. Expect exactly `limit` successes and the rest 402.
- **`$executeRaw` returns a row count, not rows.** Zero means the guard failed. Use
  `Prisma.sql`/tagged-template parameters — never interpolate the account id into the string.
- **Refund must be best-effort and silent.** If the refund itself fails, the user must still get
  the original 503, not a confusing secondary error. Wrap it and log.
- **A 404 must not consume a credit** — tenancy is checked before reserving, which also means we
  never spend a credit on a job the caller cannot see.
- **Existing suites will start consuming credits.** The default limit (100) must be comfortably
  above what any single e2e suite uses per account, or unrelated tests will start 402ing. Each test
  creates a fresh account, so per-account usage stays tiny — but worth watching if a suite ever
  loops.
