import {
  BadGatewayException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JobsService } from '../jobs/jobs.service';
import { AuthPayload } from '../auth/auth.types';
import { GenerateDescriptionDto } from './dto/generate-description.dto';
import {
  AI_PROVIDER,
  DEFAULT_GOAL,
  MalformedAiResponseError,
  isJobDescriptionSuggestion,
} from './ai.types';
// Types only: required by isolatedModules + emitDecoratorMetadata, because
// AiProvider appears in a decorated constructor signature below.
import type { AiProvider, JobDescriptionSuggestion } from './ai.types';

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly jobs: JobsService,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
  ) {}

  async generateDescription(
    user: AuthPayload,
    jobId: string,
    dto: GenerateDescriptionDto,
  ): Promise<JobDescriptionSuggestion> {
    // Tenancy first: a job outside the caller's account is a 404, and we spend
    // nothing asking a model about it.
    const job = await this.jobs.findOne(user, jobId);

    let suggestion: JobDescriptionSuggestion;
    try {
      suggestion = await this.provider.generateJobDescription({
        title: job.title,
        description: job.description,
        goal: dto.goal?.trim() || DEFAULT_GOAL,
      });
    } catch (err) {
      if (err instanceof MalformedAiResponseError) {
        throw new BadGatewayException(err.message);
      }
      // Log the message only — never the error object, which can carry request
      // details including the API key.
      this.logger.error(
        `AI description failed for job ${jobId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      throw new ServiceUnavailableException(
        'The AI service is unavailable. Please try again.',
      );
    }

    // Types are a compile-time promise; a model is a runtime stranger.
    if (!isJobDescriptionSuggestion(suggestion)) {
      throw new BadGatewayException(
        'The AI provider returned an unusable response',
      );
    }

    return {
      enhancedDescription: suggestion.enhancedDescription,
      keywords: suggestion.keywords,
    };
  }
}
