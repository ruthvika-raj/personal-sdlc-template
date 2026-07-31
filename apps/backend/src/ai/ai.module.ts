import 'dotenv/config';
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AiController } from './ai.controller';
import { BulkScoringService } from './bulk-scoring.service';
import { ScoringProcessor } from './scoring.processor';
import { SCORING_QUEUE } from './scoring.queue';
import { AiService } from './ai.service';
import { AiCreditsController } from './ai-credits.controller';
import { AiCreditsService } from './ai-credits.service';
import { GeminiProvider } from './gemini.provider';
import { AI_PROVIDER } from './ai.types';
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
    // Redis connection for BullMQ. Defaults match docker-compose (6399, not
    // 6379, because a native redis-server usually already holds 6379).
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST ?? '127.0.0.1',
        port: Number(process.env.REDIS_PORT ?? 6399),
      },
    }),
    BullModule.registerQueue({ name: SCORING_QUEUE }),
  ],
  controllers: [AiController, AiCreditsController],
  providers: [
    AiService,
    AiCreditsService,
    BulkScoringService,
    ScoringProcessor,
    // Swap this one line to change LLM vendor; nothing else moves.
    { provide: AI_PROVIDER, useClass: GeminiProvider },
  ],
})
export class AiModule {}
