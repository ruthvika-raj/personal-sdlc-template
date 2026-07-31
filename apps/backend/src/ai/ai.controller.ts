import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AiService } from './ai.service';
import { BulkScoringService } from './bulk-scoring.service';
import { GenerateDescriptionDto } from './dto/generate-description.dto';
import { ScoreAllDto } from './dto/score-all.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthPayload } from '../auth/auth.types';

@Controller('jobs/:jobId')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly bulk: BulkScoringService,
  ) {}

  // 202 Accepted, not 200: the work has been accepted for processing, not
  // finished. At ~3-8s per model call a pipeline cannot be scored inside a
  // request, so the caller polls the batch below.
  @Post('candidates/score-all')
  @HttpCode(HttpStatus.ACCEPTED)
  scoreAll(
    @CurrentUser() user: AuthPayload,
    @Param('jobId') jobId: string,
    @Query() query: ScoreAllDto,
  ) {
    return this.bulk.scoreAll(user, jobId, query.rescore === true);
  }

  @Get('scoring-batches/:batchId')
  batchStatus(
    @CurrentUser() user: AuthPayload,
    @Param('jobId') jobId: string,
    @Param('batchId') batchId: string,
  ) {
    return this.bulk.batchStatus(user, jobId, batchId);
  }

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
