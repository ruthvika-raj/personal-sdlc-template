# Plan: Phase 12 — Job ↔ Candidate linking (applications)

**Date:** 2026-07-28 · **Branch:** `phase-12-job-candidates` · **Decisions:** `.agent/decisions.log` (Phase 12 entries)

## Design summary
An explicit `Application` join connecting a Job and a Candidate with a pipeline stage. Cross-entity tenancy: both must belong to the caller's account.

- **Model:** `Application { id, jobId FK (cascade), candidateId FK (cascade), stage (ApplicationStage default APPLIED), addedById FK? (User, SetNull), createdAt, updatedAt }`, `@@unique([jobId, candidateId])`. Reverse relations: `Job.applications`, `Candidate.applications`, `User.addedApplications`.
- **Stages:** APPLIED · SCREENING · SHORTLISTED · INTERVIEW · OFFER · HIRED · REJECTED. Free-form moves.
- **Tenancy:** scope via the job relation (`job: { accountId: user.accountId }`); no denormalized accountId.
- **Endpoints (auth, token-scoped):**
  - `POST /jobs/:jobId/candidates { candidateId }` → link (stage APPLIED). Job or candidate not in account → 404; already linked → 409.
  - `GET /jobs/:jobId/candidates` → list applications, `include: { candidate: true }`.
  - `PATCH /jobs/:jobId/candidates/:candidateId { stage }` → move stage.
  - `DELETE /jobs/:jobId/candidates/:candidateId` → unlink.
- **OUT:** custom pipelines/phases, templates, matching scores, feedback, candidate-side view.

## Blocks & chunks

### Block 1 — Schema
- [ ] 1.1 `ApplicationStage` enum + `Application` model + reverse relations; additive migration (`diff`+`deploy`); `generate`.

### Block 2 — Applications feature (TDD)
- [ ] 2.1 RED: `applications.e2e-spec.ts` — add→201 (stage APPLIED, includes candidate); list contains w/ candidate; dup add→409; add candidate from another account→404; add to job not in account→404; add missing candidate→404; move stage→200 updated; invalid stage→400; delete→200 then list empty; cross-account list→404; no-token→401.
- [ ] 2.2 GREEN: `AddCandidateDto` (`@IsUUID` candidateId), `MoveStageDto` (`@IsIn(stages)`); `ApplicationsService` (verify job+candidate in account; `findApp` via `job.accountId`; create catch P2002→409); `ApplicationsController` (`@Controller('jobs/:jobId/candidates')`, JwtAuthGuard, `@CurrentUser`); `ApplicationsModule`; register in AppModule.
- [ ] 2.3 REFACTOR: keep green.

### Block 3 — Verify & document
- [ ] 3.1 Full suite green; live: create job+candidate → link → list → move stage → unlink; cross-account 404.
- [ ] 3.2 Update roadmap, history. Commit.

## Risks / gotchas
- Reverse relation fields required on Job, Candidate, User.
- Cross-entity tenancy: check BOTH job and candidate belong to the account before linking.
- `@@unique([jobId, candidateId])` → P2002 on duplicate link → 409.
- Tests need auth (makeOwner) + create a job + a candidate + ThrottlerStorage no-op + Docker Postgres; run `--runInBand` (already default).
