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
} from './../src/ai/ai.types';

interface Balance {
  used: number;
  limit: number;
  remaining: number;
}

const uniqueEmail = () =>
  `cred-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';

// Controllable fake: `mode` decides whether the model succeeds, throws, or
// returns a shape the service must reject.
class ControllableAiProvider implements AiProvider {
  readonly modelId = 'fake-model-v1';
  readonly embeddingModelId = 'fake-embedding-v1';
  mode: 'ok' | 'throw' | 'malformed' = 'ok';
  calls = 0;

  // Phase 18 widened the port. Embeddings deliberately do NOT spend credits,
  // so this must stay outside the `calls` counter and ignore `mode` — an
  // embedding failing is not one of the states this suite is asserting on.
  embed() {
    return Promise.resolve(new Array<number>(EMBEDDING_DIMS).fill(0.01));
  }

  generateJobDescription() {
    this.calls++;
    if (this.mode === 'throw')
      return Promise.reject(new Error('upstream down'));
    if (this.mode === 'malformed') {
      return Promise.resolve({ nope: true }) as unknown as Promise<{
        enhancedDescription: string;
        keywords: string[];
      }>;
    }
    return Promise.resolve({ enhancedDescription: 'ok', keywords: ['a'] });
  }

  scoreCandidate() {
    this.calls++;
    if (this.mode === 'throw')
      return Promise.reject(new Error('upstream down'));
    if (this.mode === 'malformed') {
      return Promise.resolve({ score: 999, reasoning: 'x' });
    }
    return Promise.resolve({ score: 70, reasoning: 'fine' });
  }
}

describe('AI credits (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const ai = new ControllableAiProvider();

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
    ai.mode = 'ok';
    ai.calls = 0;
  });

  async function makeOwner(): Promise<{ token: string; email: string }> {
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Credit Co', email, password: PASSWORD })
      .expect(201);
    await prisma.account.update({
      where: { email },
      data: { status: 'ACTIVE' },
    });
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return {
      token: (login.body as { accessToken: string }).accessToken,
      email,
    };
  }

  const post = (url: string, token: string) =>
    request(app.getHttpServer())
      .post(url)
      .set('Authorization', `Bearer ${token}`);
  const get = (url: string, token: string) =>
    request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${token}`);

  const balance = async (token: string) =>
    (await get('/ai/credits', token).expect(200)).body as Balance;

  // Force an account's quota to an exact state, to test boundaries cheaply.
  const setQuota = (email: string, used: number, limit: number) =>
    prisma.account.update({
      where: { email },
      data: { aiCreditsUsed: used, aiCreditLimit: limit },
    });

  async function makeJob(token: string) {
    return (
      (await post('/jobs', token).send({ title: 'Engineer' }).expect(201))
        .body as { id: string }
    ).id;
  }

  async function makeLinkedPair(token: string) {
    const jobId = await makeJob(token);
    const candidateId = (
      (
        await post('/candidates', token)
          .send({ name: 'Cand', email: uniqueEmail() })
          .expect(201)
      ).body as { id: string }
    ).id;
    await post(`/jobs/${jobId}/candidates`, token)
      .send({ candidateId })
      .expect(201);
    return { jobId, candidateId };
  }

  it('reports a fresh balance of 0 used against the default limit', async () => {
    const { token } = await makeOwner();
    const b = await balance(token);
    expect(b.used).toBe(0);
    expect(b.limit).toBeGreaterThan(0);
    expect(b.remaining).toBe(b.limit);
  });

  it('consumes one credit for a generated description', async () => {
    const { token } = await makeOwner();
    const jobId = await makeJob(token);

    await post(`/jobs/${jobId}/ai/description`, token).send({}).expect(201);

    const b = await balance(token);
    expect(b.used).toBe(1);
    expect(b.remaining).toBe(b.limit - 1);
  });

  it('consumes one credit per score', async () => {
    const { token } = await makeOwner();
    const { jobId, candidateId } = await makeLinkedPair(token);

    await post(`/jobs/${jobId}/candidates/${candidateId}/score`, token).expect(
      201,
    );
    await post(`/jobs/${jobId}/candidates/${candidateId}/score`, token).expect(
      201,
    );

    expect((await balance(token)).used).toBe(2);
  });

  it('returns 402 when the quota is exhausted and never calls the provider', async () => {
    const { token, email } = await makeOwner();
    const jobId = await makeJob(token);
    await setQuota(email, 5, 5);
    ai.calls = 0;

    await post(`/jobs/${jobId}/ai/description`, token).send({}).expect(402);

    expect(ai.calls).toBe(0);
    expect((await balance(token)).used).toBe(5); // unchanged
  });

  it('refunds the credit when the provider fails (503)', async () => {
    const { token, email } = await makeOwner();
    const jobId = await makeJob(token);
    await setQuota(email, 10, 100);

    ai.mode = 'throw';
    await post(`/jobs/${jobId}/ai/description`, token).send({}).expect(503);

    // Charging for our upstream's outage would be user-hostile.
    expect((await balance(token)).used).toBe(10);
  });

  it('refunds the credit when the model returns an unusable reply (502)', async () => {
    const { token, email } = await makeOwner();
    const { jobId, candidateId } = await makeLinkedPair(token);
    await setQuota(email, 10, 100);

    ai.mode = 'malformed';
    await post(`/jobs/${jobId}/candidates/${candidateId}/score`, token).expect(
      502,
    );

    expect((await balance(token)).used).toBe(10);
  });

  it('consumes nothing when the request 404s on tenancy', async () => {
    const owner = await makeOwner();
    const stranger = await makeOwner();
    const jobId = await makeJob(owner.token);

    await post(`/jobs/${jobId}/ai/description`, stranger.token)
      .send({})
      .expect(404);

    expect((await balance(stranger.token)).used).toBe(0);
    expect(ai.calls).toBe(0);
  });

  it('keeps quotas per-account: one account exhausting does not affect another', async () => {
    const a = await makeOwner();
    const b = await makeOwner();
    const jobA = await makeJob(a.token);
    const jobB = await makeJob(b.token);
    await setQuota(a.email, 3, 3);

    await post(`/jobs/${jobA}/ai/description`, a.token).send({}).expect(402);
    await post(`/jobs/${jobB}/ai/description`, b.token).send({}).expect(201);

    expect((await balance(b.token)).used).toBe(1);
  });

  it('requires a token for the balance endpoint (401)', async () => {
    await request(app.getHttpServer()).get('/ai/credits').expect(401);
  });

  // THE test for this phase. A check-then-increment implementation passes every
  // test above and fails this one.
  it('never exceeds the limit under concurrent requests', async () => {
    const { token, email } = await makeOwner();
    const { jobId, candidateId } = await makeLinkedPair(token);

    const LIMIT = 5;
    const ATTEMPTS = 15;
    await setQuota(email, 0, LIMIT);

    const results = await Promise.all(
      Array.from({ length: ATTEMPTS }, () =>
        post(`/jobs/${jobId}/candidates/${candidateId}/score`, token).then(
          (r) => r.status,
        ),
      ),
    );

    const ok = results.filter((s) => s === 201).length;
    const denied = results.filter((s) => s === 402).length;

    expect(ok).toBe(LIMIT);
    expect(denied).toBe(ATTEMPTS - LIMIT);

    const b = await balance(token);
    expect(b.used).toBe(LIMIT); // never LIMIT + n
    expect(b.remaining).toBe(0);
  });
});
