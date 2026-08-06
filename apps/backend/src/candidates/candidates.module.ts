import { Module } from '@nestjs/common';
import { CandidatesController } from './candidates.controller';
import { CandidatesService } from './candidates.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { EmbeddingsModule } from '../ai/embeddings.module';

@Module({
  // EmbeddingsModule (not AiModule) so a candidate write can request an
  // embedding without pulling in the whole AI feature set — AiModule already
  // depends on Jobs and Applications, which would make that a cycle.
  imports: [PrismaModule, AuthModule, EmbeddingsModule],
  controllers: [CandidatesController],
  providers: [CandidatesService],
})
export class CandidatesModule {}
