import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { RecommendationsService } from './recommendations.service';
import { EmbeddingsService } from './embeddings.service';
import { EmbeddingEnqueuer } from './embedding.enqueuer';
import { ListRecommendationsDto } from './dto/list-recommendations.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthPayload } from '../auth/auth.types';

@Controller()
@UseGuards(JwtAuthGuard)
export class RecommendationsController {
  constructor(
    private readonly recommendations: RecommendationsService,
    private readonly embeddings: EmbeddingsService,
    private readonly enqueuer: EmbeddingEnqueuer,
  ) {}

  @Get('jobs/:jobId/recommendations')
  forJob(
    @CurrentUser() user: AuthPayload,
    @Param('jobId') jobId: string,
    @Query() query: ListRecommendationsDto,
  ) {
    return this.recommendations.forJob(user, jobId, query);
  }

  // Backfill for candidates created before embeddings existed, or whose
  // embedding failed. 202 because the work happens on the queue.
  @Post('candidates/embed-all')
  @HttpCode(HttpStatus.ACCEPTED)
  async embedAll(@CurrentUser() user: AuthPayload) {
    const ids = await this.embeddings.unembeddedCandidateIds(user.accountId);
    await this.enqueuer.enqueueMany(ids);
    return { queued: ids.length };
  }
}
