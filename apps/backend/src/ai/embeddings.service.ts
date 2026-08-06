import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AI_PROVIDER, EMBEDDING_DIMS } from './ai.types';
import type { AiProvider } from './ai.types';

/**
 * Turns a candidate into a vector and stores it.
 *
 * Everything here is raw SQL because Prisma has no vector type: the column is
 * declared `Unsupported("vector(768)")`, so the query builder can neither read
 * nor write it. Same bar as the raw SQL in Phase 16 — the ORM genuinely cannot
 * express the operation.
 */
@Injectable()
export class EmbeddingsService {
  private readonly logger = new Logger(EmbeddingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
  ) {}

  /** The text we actually embed: everything that says what this person does. */
  static candidateText(c: {
    name: string;
    headline: string | null;
    skills: string[];
  }): string {
    return [c.name, c.headline ?? '', c.skills.join(', ')]
      .filter((part) => part.trim().length > 0)
      .join('. ');
  }

  async embedCandidate(candidateId: string): Promise<void> {
    const candidate = await this.prisma.candidate.findUnique({
      where: { id: candidateId },
      select: { id: true, name: true, headline: true, skills: true },
    });
    if (!candidate) {
      // Deleted between enqueue and processing — nothing to do.
      return;
    }

    const vector = await this.provider.embed(
      EmbeddingsService.candidateText(candidate),
    );

    await this.prisma.$executeRaw`
      UPDATE "Candidate"
         SET "embedding"      = ${toVectorLiteral(vector)}::vector,
             "embeddingModel" = ${this.provider.embeddingModelId},
             "embeddedAt"     = NOW()
       WHERE "id" = ${candidateId}
    `;
  }

  /** Ids of this account's candidates that still need an embedding. */
  async unembeddedCandidateIds(accountId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id"
        FROM "Candidate"
       WHERE "accountId" = ${accountId}
         AND "embedding" IS NULL
    `;
    return rows.map((r) => r.id);
  }
}

/**
 * pgvector takes its literal as a string like '[0.1,0.2,...]', cast with
 * ::vector. Built from a number array only — never from user input.
 */
export function toVectorLiteral(values: number[]): string {
  if (values.length !== EMBEDDING_DIMS) {
    throw new Error(
      `Refusing to store a ${values.length}-dimension vector; expected ${EMBEDDING_DIMS}`,
    );
  }
  return `[${values.join(',')}]`;
}
