import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { isUniqueViolation } from '../prisma/prisma-errors';
import { AuthPayload } from '../auth/auth.types';
import { CreateCandidateDto } from './dto/create-candidate.dto';
import { UpdateCandidateDto } from './dto/update-candidate.dto';
import { EmbeddingEnqueuer } from '../ai/embedding.enqueuer';

const DUPLICATE_MSG =
  'A candidate with this email already exists in this account';

// Scoped to the caller's account (user.accountId); email is unique per account.
@Injectable()
export class CandidatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingEnqueuer,
  ) {}

  async create(user: AuthPayload, dto: CreateCandidateDto) {
    try {
      const candidate = await this.prisma.candidate.create({
        data: {
          name: dto.name,
          email: dto.email,
          phone: dto.phone,
          headline: dto.headline,
          skills: dto.skills ?? [],
          accountId: user.accountId,
          createdById: user.sub,
        },
      });
      // Embedding happens off the request path: it is optional metadata, so a
      // slow or failing provider must never make creating a candidate fail.
      await this.embeddings.enqueue(candidate.id);
      return candidate;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(DUPLICATE_MSG);
      }
      throw error;
    }
  }

  findAll(user: AuthPayload) {
    return this.prisma.candidate.findMany({
      where: { accountId: user.accountId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(user: AuthPayload, id: string) {
    const candidate = await this.prisma.candidate.findFirst({
      where: { id, accountId: user.accountId },
    });
    if (!candidate) {
      throw new NotFoundException(`Candidate ${id} not found`);
    }
    return candidate;
  }

  async update(user: AuthPayload, id: string, dto: UpdateCandidateDto) {
    await this.findOne(user, id); // 404 if not in this account
    try {
      const candidate = await this.prisma.candidate.update({
        where: { id },
        data: { ...dto },
      });
      // The embedded text (name/headline/skills) may have changed, so the
      // stored vector is now stale — re-embed off the request path.
      await this.embeddings.enqueue(candidate.id);
      return candidate;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(DUPLICATE_MSG);
      }
      throw error;
    }
  }

  async remove(user: AuthPayload, id: string) {
    await this.findOne(user, id);
    return this.prisma.candidate.delete({ where: { id } });
  }
}
