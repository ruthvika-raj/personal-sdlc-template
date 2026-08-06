import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { MailService } from './../src/mail/mail.service';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaService } from './../src/prisma/prisma.service';
import {
  AI_PROVIDER,
  EMBEDDING_DIMS,
  type AiProvider,
  type CandidateScoreInput,
} from './../src/ai/ai.types';

interface JobResponse {
  id: string;
}
interface CandidateResponse {
  id: string;
}
interface ApplicationResponse {
  id: string;
  candidateId: string;
  aiScore: number | null;
  aiReasoning: string | null;
  aiScoredAt: string | null;
  aiModel: string | null;
}

const uniqueEmail = () =>
  `score-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

// Same seam as Phase 13 — one fake standing in for the whole LLM, now with a
// second method. If the port was designed right this needed no new wiring.
class FakeAiProvider implements AiProvider {
  readonly modelId = 'fake-model-v1';
  readonly embeddingModelId = 'fake-embedding-v1';
  scoreCalls: CandidateScoreInput[] = [];
  scoreImpl: (input: CandidateScoreInput) => Promise<unknown> = () =>
    Promise.resolve({
      score: 82,
      reasoning: 'Strong overlap on the core stack.',
    });

  generateJobDescription() {
    return Promise.resolve({
      enhancedDescription: 'unused here',
      keywords: [],
    });
  }

  // Phase 18: candidates created here get an embedding enqueued.
  embed() {
    return Promise.resolve(new Array<number>(EMBEDDING_DIMS).fill(0.01));
  }

  scoreCandidate(input: CandidateScoreInput) {
    this.scoreCalls.push(input);
    return this.scoreImpl(input) as Promise<{
      score: number;
      reasoning: string;
    }>;
  }
}

describe('AI match scoring (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const ai = new FakeAiProvider();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({ sendActivation: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () => ({
          totalHits: 0,
          timeToExpire: 60000,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .overrideProvider(AI_PROVIDER)
      .useValue(ai)
      .compile();
    app = moduleRef.createNestApplication();
    prisma = app.get(PrismaService);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    ai.scoreCalls = [];
    ai.scoreImpl = () =>
      Promise.resolve({
        score: 82,
        reasoning: 'Strong overlap on the core stack.',
      });
  });

  async function makeOwner(): Promise<{ token: string }> {
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Score Co', email, password: PASSWORD })
      .expect(201);
    await prisma.account.update({
      where: { email },
      data: { status: 'ACTIVE' },
    });
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return { token: (login.body as { accessToken: string }).accessToken };
  }

  const post = (url: string, token: string) =>
    request(app.getHttpServer())
      .post(url)
      .set('Authorization', `Bearer ${token}`);
  const get = (url: string, token: string) =>
    request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${token}`);

  // Builds an account with a job and a candidate already linked together.
  async function makeLinkedPair(token: string) {
    const job = (
      await post('/jobs', token)
        .send({
          title: 'Senior Engineer',
          description: 'Kubernetes and Postgres',
        })
        .expect(201)
    ).body as JobResponse;
    const candidate = (
      await post('/candidates', token)
        .send({
          name: 'Ada Lovelace',
          email: uniqueEmail(),
          headline: 'Platform engineer',
          skills: ['Kubernetes', 'PostgreSQL'],
        })
        .expect(201)
    ).body as CandidateResponse;
    await post(`/jobs/${job.id}/candidates`, token)
      .send({ candidateId: candidate.id })
      .expect(201);
    return { job, candidate };
  }

  const scoreUrl = (jobId: string, candidateId: string) =>
    `/jobs/${jobId}/candidates/${candidateId}/score`;

  it('scores a linked candidate and returns the score with reasoning', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);

    const res = await post(scoreUrl(job.id, candidate.id), token).expect(201);

    const body = res.body as ApplicationResponse;
    expect(body.aiScore).toBe(82);
    expect(body.aiReasoning).toBe('Strong overlap on the core stack.');
    expect(body.aiScoredAt).toBeTruthy();
    // Records which model produced it, so old scores stay interpretable.
    expect(body.aiModel).toBe('fake-model-v1');
  });

  it('persists the score so it comes back on the job pipeline list', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);

    await post(scoreUrl(job.id, candidate.id), token).expect(201);

    const list = (
      (await get(`/jobs/${job.id}/candidates`, token).expect(200)).body as {
        data: ApplicationResponse[];
      }
    ).data;
    const row = list.find((a) => a.candidateId === candidate.id);
    expect(row?.aiScore).toBe(82);
    expect(row?.aiReasoning).toBe('Strong overlap on the core stack.');
  });

  it('passes job and candidate context through to the provider', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);

    await post(scoreUrl(job.id, candidate.id), token).expect(201);

    expect(ai.scoreCalls).toHaveLength(1);
    expect(ai.scoreCalls[0]).toMatchObject({
      jobTitle: 'Senior Engineer',
      jobDescription: 'Kubernetes and Postgres',
      candidateName: 'Ada Lovelace',
      candidateHeadline: 'Platform engineer',
    });
    expect(ai.scoreCalls[0].candidateSkills).toEqual([
      'Kubernetes',
      'PostgreSQL',
    ]);
  });

  it('re-scoring overwrites the previous score and moves aiScoredAt', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);

    const first = (
      await post(scoreUrl(job.id, candidate.id), token).expect(201)
    ).body as ApplicationResponse;

    ai.scoreImpl = () =>
      Promise.resolve({ score: 41, reasoning: 'Weaker on the core stack.' });
    await new Promise((r) => setTimeout(r, 5));

    const second = (
      await post(scoreUrl(job.id, candidate.id), token).expect(201)
    ).body as ApplicationResponse;

    expect(second.aiScore).toBe(41);
    expect(second.aiReasoning).toBe('Weaker on the core stack.');
    expect(new Date(second.aiScoredAt!).getTime()).toBeGreaterThan(
      new Date(first.aiScoredAt!).getTime(),
    );
  });

  it('accepts the boundary scores 0 and 100', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);

    ai.scoreImpl = () =>
      Promise.resolve({ score: 0, reasoning: 'No overlap.' });
    let res = await post(scoreUrl(job.id, candidate.id), token).expect(201);
    expect((res.body as ApplicationResponse).aiScore).toBe(0);

    ai.scoreImpl = () =>
      Promise.resolve({ score: 100, reasoning: 'Perfect fit.' });
    res = await post(scoreUrl(job.id, candidate.id), token).expect(201);
    expect((res.body as ApplicationResponse).aiScore).toBe(100);
  });

  it('returns 404 when the candidate is not linked to this job', async () => {
    const { token } = await makeOwner();
    const { job } = await makeLinkedPair(token);
    const other = (
      await post('/candidates', token)
        .send({ name: 'Unlinked', email: uniqueEmail() })
        .expect(201)
    ).body as CandidateResponse;

    await post(scoreUrl(job.id, other.id), token).expect(404);
    expect(ai.scoreCalls).toHaveLength(0);
  });

  it("returns 404 for another account's job and never calls the provider", async () => {
    const owner = await makeOwner();
    const stranger = await makeOwner();
    const { job, candidate } = await makeLinkedPair(owner.token);

    await post(scoreUrl(job.id, candidate.id), stranger.token).expect(404);
    expect(ai.scoreCalls).toHaveLength(0);
  });

  it('returns 404 for a job that does not exist', async () => {
    const { token } = await makeOwner();
    const { candidate } = await makeLinkedPair(token);
    await post(scoreUrl(MISSING_ID, candidate.id), token).expect(404);
  });

  it('returns 401 without a token', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);
    await request(app.getHttpServer())
      .post(scoreUrl(job.id, candidate.id))
      .expect(401);
  });

  it('returns 503 when the provider fails, leaving any previous score intact', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);
    await post(scoreUrl(job.id, candidate.id), token).expect(201);

    ai.scoreImpl = () => Promise.reject(new Error('upstream exploded'));
    await post(scoreUrl(job.id, candidate.id), token).expect(503);

    const list = (
      (await get(`/jobs/${job.id}/candidates`, token).expect(200)).body as {
        data: ApplicationResponse[];
      }
    ).data;
    expect(list.find((a) => a.candidateId === candidate.id)?.aiScore).toBe(82);
  });

  it('returns 502 when the model returns an out-of-range score', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);
    ai.scoreImpl = () =>
      Promise.resolve({ score: 150, reasoning: 'Too good.' });
    await post(scoreUrl(job.id, candidate.id), token).expect(502);
  });

  it('returns 502 when the model returns a negative score', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);
    ai.scoreImpl = () => Promise.resolve({ score: -5, reasoning: 'Awful.' });
    await post(scoreUrl(job.id, candidate.id), token).expect(502);
  });

  it('returns 502 when the model returns a non-numeric score', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);
    ai.scoreImpl = () =>
      Promise.resolve({ score: 'high', reasoning: 'Vibes.' });
    await post(scoreUrl(job.id, candidate.id), token).expect(502);
  });

  it('returns 502 when the model returns a fractional score', async () => {
    const { token } = await makeOwner();
    const { job, candidate } = await makeLinkedPair(token);
    ai.scoreImpl = () =>
      Promise.resolve({ score: 82.5, reasoning: 'Precisely vague.' });
    await post(scoreUrl(job.id, candidate.id), token).expect(502);
  });
});
