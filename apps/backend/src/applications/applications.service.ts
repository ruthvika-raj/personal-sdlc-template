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

  async list(user: AuthPayload, jobId: string) {
    await this.assertJobInAccount(user, jobId);
    return this.prisma.application.findMany({
      where: { jobId },
      include: { candidate: true },
      orderBy: { createdAt: 'desc' },
    });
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
