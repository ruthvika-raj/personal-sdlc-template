import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import { EMBEDDING_QUEUE } from './embedding.queue';
import type { EmbedJobData } from './embedding.queue';

/**
 * The seam that lets CandidatesModule request an embedding without depending on
 * the whole AI module. Enqueuing is best-effort: if Redis is unavailable the
 * candidate write must still succeed.
 */
@Injectable()
export class EmbeddingEnqueuer {
  private readonly logger = new Logger(EmbeddingEnqueuer.name);

  constructor(
    @InjectQueue(EMBEDDING_QUEUE) private readonly queue: Queue<EmbedJobData>,
  ) {}

  async enqueue(candidateId: string): Promise<void> {
    try {
      await this.queue.add('embed-candidate', { candidateId });
    } catch (err) {
      this.logger.warn(
        `Could not enqueue an embedding for candidate ${candidateId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async enqueueMany(candidateIds: string[]): Promise<void> {
    if (candidateIds.length === 0) return;
    try {
      await this.queue.addBulk(
        candidateIds.map((candidateId) => ({
          name: 'embed-candidate',
          data: { candidateId },
        })),
      );
    } catch (err) {
      this.logger.warn(
        `Could not enqueue ${candidateIds.length} embeddings: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
