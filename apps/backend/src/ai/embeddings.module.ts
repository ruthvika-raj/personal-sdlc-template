import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../prisma/prisma.module';
import { EmbeddingsService } from './embeddings.service';
import { EmbeddingProcessor } from './embedding.processor';
import { EmbeddingEnqueuer } from './embedding.enqueuer';
import { EMBEDDING_QUEUE } from './embedding.queue';
import { AiProviderModule } from './ai-provider.module';

/**
 * Split out from AiModule so CandidatesModule can enqueue an embedding on
 * write without importing the whole AI feature set (which would be a cycle:
 * AiModule already depends on Jobs and Applications).
 */
@Module({
  imports: [
    PrismaModule,
    AiProviderModule,
    BullModule.registerQueue({ name: EMBEDDING_QUEUE }),
  ],
  providers: [EmbeddingsService, EmbeddingProcessor, EmbeddingEnqueuer],
  exports: [EmbeddingsService, EmbeddingEnqueuer],
})
export class EmbeddingsModule {}
