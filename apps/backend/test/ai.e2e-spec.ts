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
  type JobDescriptionInput,
} from './../src/ai/ai.types';

interface JobResponse {
  id: string;
  title: string;
  description: string | null;
}

interface SuggestionResponse {
  enhancedDescription: string;
  keywords: string[];
}

const uniqueEmail = () =>
  `ai-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

/**
 * A stand-in for the real LLM. Every test drives it: `calls` records what the
 * service handed the provider, and `impl` decides what comes back (or throws).
 * No test touches the network, needs an API key, or costs money.
 */
class FakeAiProvider implements AiProvider {
  readonly modelId = 'fake-model-v1';
  readonly embeddingModelId = 'fake-embedding-v1';
  calls: JobDescriptionInput[] = [];
  impl: (input: JobDescriptionInput) => Promise<unknown> = () =>
    Promise.resolve({
      enhancedDescription: 'A polished description.',
      keywords: ['TypeScript', 'NestJS'],
    });

  generateJobDescription(input: JobDescriptionInput) {
    this.calls.push(input);
    return this.impl(input) as Promise<{
      enhancedDescription: string;
      keywords: string[];
    }>;
  }

  // Phase 14 widened the port; this suite doesn't exercise scoring.
  scoreCandidate() {
    return Promise.resolve({ score: 50, reasoning: 'unused here' });
  }

  // Phase 18 widened it again; this suite doesn't exercise embeddings either.
  embed() {
    return Promise.resolve(new Array<number>(EMBEDDING_DIMS).fill(0.01));
  }
}

describe('AI job description (e2e)', () => {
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
    ai.calls = [];
    ai.impl = () =>
      Promise.resolve({
        enhancedDescription: 'A polished description.',
        keywords: ['TypeScript', 'NestJS'],
      });
  });

  async function makeOwner(): Promise<{ accountId: string; token: string }> {
    const email = uniqueEmail();
    const signup = await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'AI Co', email, password: PASSWORD })
      .expect(201);
    const accountId = (signup.body as { id: string }).id;
    await prisma.account.update({
      where: { email },
      data: { status: 'ACTIVE' },
    });
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return {
      accountId,
      token: (login.body as { accessToken: string }).accessToken,
    };
  }

  const post = (url: string, token: string) =>
    request(app.getHttpServer())
      .post(url)
      .set('Authorization', `Bearer ${token}`);

  async function createJob(
    token: string,
    title = 'Senior Engineer',
    description: string | null = 'Build things',
  ): Promise<JobResponse> {
    const res = await post('/jobs', token)
      .send(description === null ? { title } : { title, description })
      .expect(201);
    return res.body as JobResponse;
  }

  it("returns a generated description and keywords for the caller's job", async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);

    const res = await post(`/jobs/${job.id}/ai/description`, token)
      .send({})
      .expect(201);

    const body = res.body as SuggestionResponse;
    expect(body.enhancedDescription).toBe('A polished description.');
    expect(body.keywords).toEqual(['TypeScript', 'NestJS']);
  });

  it('passes the job title, description and goal through to the provider', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token, 'Staff Designer', 'Draw things');

    await post(`/jobs/${job.id}/ai/description`, token)
      .send({ goal: 'Make it more inclusive' })
      .expect(201);

    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]).toMatchObject({
      title: 'Staff Designer',
      description: 'Draw things',
      goal: 'Make it more inclusive',
    });
  });

  it('applies a default goal when none is supplied', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);

    await post(`/jobs/${job.id}/ai/description`, token).send({}).expect(201);

    expect(ai.calls[0].goal).toBeTruthy();
  });

  it('works for a job that has no description yet', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token, 'Bare Job', null);

    await post(`/jobs/${job.id}/ai/description`, token).send({}).expect(201);

    expect(ai.calls[0].description).toBeNull();
  });

  it('returns 404 for a job in another account and never calls the provider', async () => {
    const owner = await makeOwner();
    const stranger = await makeOwner();
    const job = await createJob(owner.token);

    await post(`/jobs/${job.id}/ai/description`, stranger.token)
      .send({})
      .expect(404);

    expect(ai.calls).toHaveLength(0);
  });

  it('returns 404 for a job that does not exist', async () => {
    const { token } = await makeOwner();
    await post(`/jobs/${MISSING_ID}/ai/description`, token)
      .send({})
      .expect(404);
    expect(ai.calls).toHaveLength(0);
  });

  it('returns 401 without a token', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);
    await request(app.getHttpServer())
      .post(`/jobs/${job.id}/ai/description`)
      .send({})
      .expect(401);
  });

  it('returns 400 for an over-long goal', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);
    await post(`/jobs/${job.id}/ai/description`, token)
      .send({ goal: 'x'.repeat(201) })
      .expect(400);
  });

  it('returns 400 for an unknown body field', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);
    await post(`/jobs/${job.id}/ai/description`, token)
      .send({ goal: 'fine', sneaky: true })
      .expect(400);
  });

  it('returns 503 when the provider fails', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);
    ai.impl = () => Promise.reject(new Error('upstream exploded'));

    await post(`/jobs/${job.id}/ai/description`, token).send({}).expect(503);
  });

  it('returns 502 when the model returns a malformed shape', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);
    ai.impl = () => Promise.resolve({ nonsense: true });

    await post(`/jobs/${job.id}/ai/description`, token).send({}).expect(502);
  });
});
