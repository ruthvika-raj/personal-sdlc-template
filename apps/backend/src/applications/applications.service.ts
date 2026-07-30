import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { isUniqueViolation } from '../prisma/prisma-errors';
import { AuthPayload } from '../auth/auth.types';
import { AddCandidateDto } from './dto/add-candidate.dto';
import { MoveStageDto } from './dto/move-stage.dto';
import { ListApplicationsDto } from './dto/list-applications.dto';
import type { Prisma } from '../../generated/prisma/client';

// Links candidates to jobs. Everything is scoped to the caller's account:
// the job (and, when linking, the candidate) must belong to it.
@Injectable()
export class ApplicationsService {
  constructor(private readonly prisma: PrismaService) {}

  async add(user: AuthPayload, jobId: string, dto: AddCandidateDto) {
    await this.assertJobInAccount(user, jobId);
    const candidate = await this.prisma.candidate.findFirst({
      where: { id: dto.candidateId, accountId: user.accountId },
    });
    if (!candidate) {
      throw new NotFoundException(`Candidate ${dto.candidateId} not found`);
    }
    try {
      return await this.prisma.application.create({
        data: { jobId, candidateId: dto.candidateId, addedById: user.sub },
        include: { candidate: true },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Candidate is already added to this job');
      }
      throw error;
    }
  }

  async list(user: AuthPayload, jobId: string, query: ListApplicationsDto) {
    await this.assertJobInAccount(user, jobId);

    const where: Prisma.ApplicationWhereInput = { jobId };
    if (query.stage) {
      where.stage = query.stage;
    }
    if (query.minScore !== undefined) {
      // gte on a nullable column also excludes NULLs, which is what we want:
      // an unscored candidate does not meet a minimum score.
      where.aiScore = { gte: query.minScore };
    }
    if (query.scored !== undefined) {
      where.aiScore = query.scored ? { not: null } : null;
    }

    const [data, total] = await this.prisma.$transaction([
      this.prisma.application.findMany({
        where,
        include: { candidate: true },
        orderBy: this.buildOrderBy(query),
        skip: query.offset,
        take: query.limit,
      }),
      // Counted with the same filters but WITHOUT skip/take, so a client can
      // render "showing 20 of 42". One transaction keeps page and total
      // consistent if a row is added mid-request.
      this.prisma.application.count({ where }),
    ]);

    return { data, total, limit: query.limit, offset: query.offset };
  }

  private buildOrderBy(
    query: ListApplicationsDto,
  ): Prisma.ApplicationOrderByWithRelationInput {
    // aiScore is nullable and Postgres defaults to NULLS FIRST on DESC, which
    // would rank every unscored candidate above the best-matching one. An
    // unscored candidate is unknown, not bad — so NULLs go last either way.
    if (query.sortBy === 'aiScore') {
      return { aiScore: { sort: query.order, nulls: 'last' } };
    }
    return { [query.sortBy]: query.order };
  }

  async moveStage(
    user: AuthPayload,
    jobId: string,
    candidateId: string,
    dto: MoveStageDto,
  ) {
    const application = await this.findApplication(user, jobId, candidateId);
    return this.prisma.application.update({
      where: { id: application.id },
      data: { stage: dto.stage },
      include: { candidate: true },
    });
  }

  async remove(user: AuthPayload, jobId: string, candidateId: string) {
    const application = await this.findApplication(user, jobId, candidateId);
    return this.prisma.application.delete({ where: { id: application.id } });
  }

  // Like findApplication, but eager-loads the job and candidate that AI
  // scoring needs to build its prompt. Same tenancy rule: the pair must be
  // linked and the job must belong to the caller's account, else 404.
  async findScorableApplication(
    user: AuthPayload,
    jobId: string,
    candidateId: string,
  ) {
    const application = await this.prisma.application.findFirst({
      where: { jobId, candidateId, job: { accountId: user.accountId } },
      include: { job: true, candidate: true },
    });
    if (!application) {
      throw new NotFoundException('Application not found');
    }
    return application;
  }

  private async assertJobInAccount(user: AuthPayload, jobId: string) {
    const job = await this.prisma.job.findFirst({
      where: { id: jobId, accountId: user.accountId },
    });
    if (!job) {
      throw new NotFoundException(`Job ${jobId} not found`);
    }
  }

  private async findApplication(
    user: AuthPayload,
    jobId: string,
    candidateId: string,
  ) {
    // Scoped through the job's account — no denormalized accountId needed.
    const application = await this.prisma.application.findFirst({
      where: { jobId, candidateId, job: { accountId: user.accountId } },
    });
    if (!application) {
      throw new NotFoundException('Application not found');
    }
    return application;
  }
}
