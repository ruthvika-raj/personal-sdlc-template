import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { EmbeddingsService } from './embeddings.service';
import { EMBEDDING_QUEUE } from './embedding.queue';
import type { EmbedJobData } from './embedding.queue';

@Processor(EMBEDDING_QUEUE, { concurrency: 5 })
export class EmbeddingProcessor extends WorkerHost {
  private readonly logger = new Logger(EmbeddingProcessor.name);

  constructor(private readonly embeddings: EmbeddingsService) {
    super();
  }

  async process(job: Job<EmbedJobData>): Promise<void> {
    try {
      await this.embeddings.embedCandidate(job.data.candidateId);
    } catch (err) {
      // An embedding is optional metadata, not a blocker: a candidate whose
      // embedding failed must remain perfectly usable everywhere else. It just
      // won't appear in recommendations until a backfill picks it up.
      this.logger.warn(
        `Embedding failed for candidate ${job.data.candidateId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
