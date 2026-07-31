import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from './ai.service';
import { SCORING_QUEUE } from './scoring.queue';
import type { ScoreJobData } from './scoring.queue';

// Capped so a large batch neither stampedes the provider nor runs perfectly
// serially (which at ~3-8s a call would take forever).
const CONCURRENCY = 5;

@Processor(SCORING_QUEUE, { concurrency: CONCURRENCY })
export class ScoringProcessor extends WorkerHost {
  private readonly logger = new Logger(ScoringProcessor.name);

  constructor(
    private readonly ai: AiService,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async process(job: Job<ScoreJobData>): Promise<void> {
    const { batchId, jobId, candidateId, user } = job.data;

    let succeeded = false;
    try {
      await this.ai.scoreCandidate(user, jobId, candidateId);
      succeeded = true;
    } catch (err) {
      // One bad candidate must not take down the batch: a provider outage or an
      // exhausted quota is recorded as a failed item and the run continues.
      this.logger.warn(
        `Scoring failed for candidate ${candidateId} in batch ${batchId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    await this.recordResult(batchId, succeeded);
  }

  /**
   * Bump the batch counters and close the batch when the last item lands.
   *
   * `increment` is atomic (`SET completed = completed + 1`) and `update`
   * returns the post-update row, so exactly one concurrent worker can observe
   * the final tally — no read-then-write race, and no double "completed".
   */
  private async recordResult(batchId: string, succeeded: boolean) {
    try {
      const batch = await this.prisma.scoringBatch.update({
        where: { id: batchId },
        data: succeeded
          ? { completed: { increment: 1 } }
          : { failed: { increment: 1 } },
      });

      if (batch.completed + batch.failed >= batch.total) {
        await this.prisma.scoringBatch.update({
          where: { id: batchId },
          data: { status: 'COMPLETED' },
        });
      }
    } catch (err) {
      // If this throws the batch would never reach a terminal state and any
      // poller would hang, so it is logged loudly rather than swallowed quietly.
      this.logger.error(
        `Could not record result for batch ${batchId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
