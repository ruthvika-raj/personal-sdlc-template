import 'dotenv/config';
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AiController } from './ai.controller';
import { BulkScoringService } from './bulk-scoring.service';
import { ScoringProcessor } from './scoring.processor';
import { SCORING_QUEUE } from './scoring.queue';
import { EmbeddingsModule } from './embeddings.module';
import { RecommendationsService } from './recommendations.service';
import { RecommendationsController } from './recommendations.controller';
import { AiService } from './ai.service';
import { AiCreditsController } from './ai-credits.controller';
import { AiCreditsService } from './ai-credits.service';
import { AiProviderModule } from './ai-provider.module';
import { JobsModule } from '../jobs/jobs.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ApplicationsModule } from '../applications/applications.module';

@Module({
  imports: [
    JobsModule,
    AuthModule,
    PrismaModule,
    ApplicationsModule,
    BullModule.registerQueue({ name: SCORING_QUEUE }),
    EmbeddingsModule,
    AiProviderModule,
  ],
  controllers: [AiController, AiCreditsController, RecommendationsController],
  providers: [
    AiService,
    AiCreditsService,
    BulkScoringService,
    ScoringProcessor,
    RecommendationsService,
  ],
})
export class AiModule {}
