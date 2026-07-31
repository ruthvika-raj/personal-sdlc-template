import {
  BadGatewayException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AiCreditsService } from './ai-credits.service';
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
    private readonly credits: AiCreditsService,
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

    const suggestion = await this.call(
      user.accountId,
      `description for job ${jobId}`,
      async () => {
        const raw = await this.provider.generateJobDescription({
          title: job.title,
          description: job.description,
          goal: dto.goal?.trim() || DEFAULT_GOAL,
        });
        // Validated inside the wrapper so an unusable reply refunds the credit
        // too — a model breaking its contract is not the caller's fault.
        // Types are a compile-time promise; a model is a runtime stranger.
        if (!isJobDescriptionSuggestion(raw)) {
          throw new MalformedAiResponseError(
            'The AI provider returned an unusable response',
          );
        }
        return raw;
      },
    );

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
      user.accountId,
      `score for job ${jobId} / candidate ${candidateId}`,
      async () => {
        const raw = await this.provider.scoreCandidate({
          jobTitle: application.job.title,
          jobDescription: application.job.description,
          candidateName: application.candidate.name,
          candidateHeadline: application.candidate.headline,
          candidateSkills: application.candidate.skills,
        });
        // Bounds are checked before the write, so a bad score leaves any
        // previous score untouched instead of overwriting it with garbage —
        // and, inside the wrapper, also refunds the credit.
        if (!isCandidateScore(raw)) {
          throw new MalformedAiResponseError(
            'The AI provider returned an invalid score',
          );
        }
        return raw;
      },
    );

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

  // One place for everything that wraps a model call: the credit reserve/refund
  // and the failure→HTTP mapping. A broken contract is 502, anything else
  // (timeout, outage, missing key) is 503.
  //
  // The credit is reserved BEFORE the call and refunded if it fails, so a
  // provider outage does not cost the caller anything, while the atomic
  // reserve still stops concurrent requests slipping past the limit.
  private async call<T>(
    accountId: string,
    what: string,
    run: () => Promise<T>,
  ): Promise<T> {
    await this.credits.reserve(accountId); // throws 402 when exhausted
    try {
      return await run();
    } catch (err) {
      await this.credits.refund(accountId);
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
