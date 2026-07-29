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
import { PrismaService } from '../prisma/prisma.service';
import { ApplicationsService } from '../applications/applications.service';
import {
  AI_PROVIDER,
  DEFAULT_GOAL,
  MalformedAiResponseError,
  isCandidateScore,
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
    private readonly applications: ApplicationsService,
    private readonly prisma: PrismaService,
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

    const suggestion = await this.call(`description for job ${jobId}`, () =>
      this.provider.generateJobDescription({
        title: job.title,
        description: job.description,
        goal: dto.goal?.trim() || DEFAULT_GOAL,
      }),
    );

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

  async scoreCandidate(user: AuthPayload, jobId: string, candidateId: string) {
    // Reuses the Applications tenancy lookup: the pair must be linked AND the
    // job must belong to the caller's account, else 404 — before any spend.
    const application = await this.applications.findScorableApplication(
      user,
      jobId,
      candidateId,
    );

    const score = await this.call(
      `score for job ${jobId} / candidate ${candidateId}`,
      () =>
        this.provider.scoreCandidate({
          jobTitle: application.job.title,
          jobDescription: application.job.description,
          candidateName: application.candidate.name,
          candidateHeadline: application.candidate.headline,
          candidateSkills: application.candidate.skills,
        }),
    );

    // Bounds are checked here, before the write: a bad score must leave any
    // previous score untouched rather than overwriting it with garbage.
    if (!isCandidateScore(score)) {
      throw new BadGatewayException(
        'The AI provider returned an invalid score',
      );
    }

    return this.prisma.application.update({
      where: { id: application.id },
      data: {
        aiScore: score.score,
        aiReasoning: score.reasoning,
        aiScoredAt: new Date(),
        aiModel: this.provider.modelId,
      },
    });
  }

  // One place mapping provider failure to HTTP: a broken contract is 502,
  // anything else (timeout, outage, missing key) is 503.
  private async call<T>(what: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      if (err instanceof MalformedAiResponseError) {
        throw new BadGatewayException(err.message);
      }
      // Log the message only — never the error object, which can carry request
      // details including the API key.
      this.logger.error(
        `AI ${what} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new ServiceUnavailableException(
        'The AI service is unavailable. Please try again.',
      );
    }
  }
}
