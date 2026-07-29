import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { AiService } from './ai.service';
import { GenerateDescriptionDto } from './dto/generate-description.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthPayload } from '../auth/auth.types';

@Controller('jobs/:jobId/ai')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(private readonly ai: AiService) {}

  // Returns a suggestion; it is deliberately NOT saved to the job. Accepting it
  // is the caller's existing PATCH /jobs/:id.
  @Post('description')
  generateDescription(
    @CurrentUser() user: AuthPayload,
    @Param('jobId') jobId: string,
    @Body() dto: GenerateDescriptionDto,
  ) {
    return this.ai.generateDescription(user, jobId, dto);
  }
}
