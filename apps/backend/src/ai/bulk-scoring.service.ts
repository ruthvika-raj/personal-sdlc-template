import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { AuthPayload } from '../auth/auth.types';
import { SCORING_QUEUE } from './scoring.queue';
import type { ScoreJobData } from './scoring.queue';

@Injectable()
export class BulkScoringService {
  constructor(
    @InjectQueue(SCORING_QUEUE) private readonly queue: Queue<ScoreJobData>,
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {}

  /**
   * Fan a job's pipeline out onto the queue. Returns immediately — the caller
   * gets a 202 and polls the batch for progress.
   */
  async scoreAll(user: AuthPayload, jobId: string, rescore: boolean) {
    await this.jobs.findOne(user, jobId); // 404 if not this account's job

    const applications = await this.prisma.application.findMany({
      where: {
        jobId,
        // Default: don't re-spend credits on candidates that already have a
        // score. `rescore=true` opts back in.
        ...(rescore ? {} : { aiScore: null }),
      },
      select: { candidateId: true },
    });

    const batch = await this.prisma.scoringBatch.create({
      data: {
        jobId,
        total: applications.length,
        // Nothing to do is already done — otherwise a poller waits forever.
        status: applications.length === 0 ? 'COMPLETED' : 'RUNNING',
      },
    });

    if (applications.length > 0) {
      await this.queue.addBulk(
        applications.map((a) => ({
          name: 'score-candidate',
          data: {
            batchId: batch.id,
            jobId,
            candidateId: a.candidateId,
            user: {
              sub: user.sub,
              email: user.email,
              accountId: user.accountId,
              role: user.role,
            },
          },
        })),
      );
    }

    return { batchId: batch.id, queued: applications.length };
  }

  async batchStatus(user: AuthPayload, jobId: string, batchId: string) {
    // Scoped through the job's account, same rule as every other read.
    const batch = await this.prisma.scoringBatch.findFirst({
      where: { id: batchId, jobId, job: { accountId: user.accountId } },
    });
    if (!batch) {
      throw new NotFoundException('Scoring batch not found');
    }
    return {
      id: batch.id,
      total: batch.total,
      completed: batch.completed,
      failed: batch.failed,
      status: batch.status,
      createdAt: batch.createdAt,
      updatedAt: batch.updatedAt,
    };
  }
}
