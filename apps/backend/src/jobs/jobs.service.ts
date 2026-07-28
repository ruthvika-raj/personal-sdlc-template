import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthPayload } from '../auth/auth.types';
import { CreateJobDto } from './dto/create-job.dto';
import { UpdateJobDto } from './dto/update-job.dto';

// Every method is scoped to the caller's account (user.accountId), so a job
// belonging to another account is simply not found.
@Injectable()
export class JobsService {
  constructor(private readonly prisma: PrismaService) {}

  create(user: AuthPayload, dto: CreateJobDto) {
    return this.prisma.job.create({
      data: {
        title: dto.title,
        description: dto.description,
        accountId: user.accountId,
        createdById: user.sub,
      },
    });
  }

  findAll(user: AuthPayload) {
    return this.prisma.job.findMany({
      where: { accountId: user.accountId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(user: AuthPayload, id: string) {
    const job = await this.prisma.job.findFirst({
      where: { id, accountId: user.accountId },
    });
    if (!job) {
      throw new NotFoundException(`Job ${id} not found`);
    }
    return job;
  }

  async update(user: AuthPayload, id: string, dto: UpdateJobDto) {
    await this.findOne(user, id); // 404 if not in this account
    return this.prisma.job.update({ where: { id }, data: { ...dto } });
  }

  async publish(user: AuthPayload, id: string) {
    const job = await this.findOne(user, id);
    if (job.status !== 'DRAFT') {
      throw new BadRequestException(
        `Cannot publish a job in status ${job.status}`,
      );
    }
    return this.prisma.job.update({
      where: { id },
      data: { status: 'PUBLISHED' },
    });
  }

  async archive(user: AuthPayload, id: string) {
    const job = await this.findOne(user, id);
    if (job.status === 'ARCHIVED') {
      throw new BadRequestException('Job is already archived');
    }
    return this.prisma.job.update({
      where: { id },
      data: { status: 'ARCHIVED' },
    });
  }
}
