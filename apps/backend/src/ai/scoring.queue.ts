// Shared names/shapes for the bulk-scoring queue, so the producer (the HTTP
// handler) and the consumer (the worker) cannot drift apart.
export const SCORING_QUEUE = 'ai-scoring';

export interface ScoreJobData {
  batchId: string;
  jobId: string;
  candidateId: string;
  // The worker runs "as" the user who requested the batch: it needs the same
  // identity the synchronous endpoint would have had, for tenancy scoping and
  // for charging the right account's credits.
  user: {
    sub: string;
    email: string;
    accountId: string;
    role: string;
  };
}
