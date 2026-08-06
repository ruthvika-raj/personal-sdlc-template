import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JobsService } from '../jobs/jobs.service';
import { AuthPayload } from '../auth/auth.types';
import { toVectorLiteral } from './embeddings.service';
import { Inject } from '@nestjs/common';
import { AI_PROVIDER } from './ai.types';
import type { AiProvider } from './ai.types';
import { ListRecommendationsDto } from './dto/list-recommendations.dto';

interface RecommendationRow {
  candidateId: string;
  name: string;
  headline: string | null;
  distance: number;
}

@Injectable()
export class RecommendationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
  ) {}

  async forJob(
    user: AuthPayload,
    jobId: string,
    query: ListRecommendationsDto,
  ) {
    const job = await this.jobs.findOne(user, jobId); // 404 if not our job

    // Embed the job's own text on the fly. It is cheap, and it means a job
    // edited a second ago recommends against its current wording rather than a
    // stale stored vector.
    const jobVector = await this.provider.embed(
      [job.title, job.description ?? ''].filter(Boolean).join('. '),
    );
    const literal = toVectorLiteral(jobVector);

    // `<=>` is cosine DISTANCE (0 = identical), so similarity is 1 - distance.
    //
    // The accountId filter lives here, inside the query. A nearest-neighbour
    // search is "closest overall" by nature: filtering after ranking would both
    // under-fill the page and risk leaking another tenant's candidates through
    // the one feature whose job is to surface people you have not seen.
    const rows = await this.prisma.$queryRaw<RecommendationRow[]>`
      SELECT c."id"        AS "candidateId",
             c."name"            AS "name",
             c."headline"        AS "headline",
             (c."embedding" <=> ${literal}::vector) AS "distance"
        FROM "Candidate" c
       WHERE c."accountId" = ${user.accountId}
         AND c."embedding" IS NOT NULL
         AND (
           ${query.includeLinked === true}
           OR NOT EXISTS (
             SELECT 1 FROM "Application" a
              WHERE a."candidateId" = c."id"
                AND a."jobId" = ${jobId}
           )
         )
       ORDER BY c."embedding" <=> ${literal}::vector
       LIMIT ${query.limit}
    `;

    return {
      data: rows.map((r) => ({
        candidateId: r.candidateId,
        name: r.name,
        headline: r.headline,
        // Rounded for readability; the ordering above uses full precision.
        similarity: Number((1 - Number(r.distance)).toFixed(4)),
      })),
    };
  }
}
