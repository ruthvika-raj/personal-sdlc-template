import { Module } from '@nestjs/common';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { GeminiProvider } from './gemini.provider';
import { AI_PROVIDER } from './ai.types';
import { JobsModule } from '../jobs/jobs.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ApplicationsModule } from '../applications/applications.module';

@Module({
  imports: [JobsModule, AuthModule, PrismaModule, ApplicationsModule],
  controllers: [AiController],
  providers: [
    AiService,
    // Swap this one line to change LLM vendor; nothing else moves.
    { provide: AI_PROVIDER, useClass: GeminiProvider },
  ],
})
export class AiModule {}
