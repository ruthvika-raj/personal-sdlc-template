import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { AiService } from './ai.service';
import { GenerateDescriptionDto } from './dto/generate-description.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthPayload } from '../auth/auth.types';

@Controller('jobs/:jobId')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(private readonly ai: AiService) {}

  // Scoring is explicit, not automatic on link: a model call takes seconds and
  // can fail, so it must not be welded to the fast candidate-linking write.
  @Post('candidates/:candidateId/score')
  scoreCandidate(
    @CurrentUser() user: AuthPayload,
    @Param('jobId') jobId: string,
    @Param('candidateId') candidateId: string,
  ) {
    return this.ai.scoreCandidate(user, jobId, candidateId);
  }

  // Returns a suggestion; it is deliberately NOT saved to the job. Accepting it
  // is the caller's existing PATCH /jobs/:id.
  @Post('ai/description')
  generateDescription(
    @CurrentUser() user: AuthPayload,
    @Param('jobId') jobId: string,
    @Body() dto: GenerateDescriptionDto,
  ) {
    return this.ai.generateDescription(user, jobId, dto);
  }
}
