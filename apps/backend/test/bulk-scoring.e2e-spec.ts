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

interface Batch {
  id: string;
  total: number;
  completed: number;
  failed: number;
  status: 'RUNNING' | 'COMPLETED';
}
interface Enqueued {
  batchId: string;
  queued: number;
}
interface Row {
  candidateId: string;
  aiScore: number | null;
  candidate: { name: string };
}

const uniqueEmail = () =>
  `bulk-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

// Fast + controllable: the worker plumbing is what's under test here, not
// model latency. `failFor` lets one specific candidate blow up so we can prove
// a single bad item does not take the whole batch down.
class BulkAiProvider implements AiProvider {
  readonly modelId = 'fake-model-v1';
  readonly embeddingModelId = 'fake-embedding-v1';
  score = 70;
  failForNames = new Set<string>();

  generateJobDescription() {
    return Promise.resolve({ enhancedDescription: 'unused', keywords: [] });
  }

  // Never fails, regardless of `failForNames`: this suite proves a bad SCORE
  // doesn't sink a batch, and an embedding error must not be mistaken for that.
  embed() {
    return Promise.resolve(new Array<number>(EMBEDDING_DIMS).fill(0.01));
  }

  scoreCandidate(input: { candidateName: string }) {
    if (this.failForNames.has(input.candidateName)) {
      return Promise.reject(new Error('provider blew up for this candidate'));
    }
    return Promise.resolve({ score: this.score, reasoning: 'bulk reasoning' });
  }
}

describe('Bulk scoring (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const ai = new BulkAiProvider();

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
    // Closes BullMQ connections too — without this Jest hangs on open handles.
    await app.close();
  });

  beforeEach(() => {
    ai.score = 70;
    ai.failForNames = new Set();
  });

  async function makeOwner() {
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Bulk Co', email, password: PASSWORD })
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

  async function makePipeline(token: string, names: string[]) {
    const jobId = (
      (await post('/jobs', token).send({ title: 'Engineer' }).expect(201))
        .body as { id: string }
    ).id;
    const ids: Record<string, string> = {};
    for (const name of names) {
      const id = (
        (
          await post('/candidates', token)
            .send({ name, email: uniqueEmail() })
            .expect(201)
        ).body as { id: string }
      ).id;
      await post(`/jobs/${jobId}/candidates`, token)
        .send({ candidateId: id })
        .expect(201);
      ids[name] = id;
    }
    return { jobId, ids };
  }

  /**
   * Poll to a terminal state rather than sleeping a fixed amount — a fixed
   * timeout is flaky under load and silently passes when the worker is broken.
   */
  async function waitForBatch(
    token: string,
    jobId: string,
    batchId: string,
    timeoutMs = 15000,
  ): Promise<Batch> {
    const started = Date.now();
    for (;;) {
      const res = await get(
        `/jobs/${jobId}/scoring-batches/${batchId}`,
        token,
      ).expect(200);
      const batch = res.body as Batch;
      if (batch.status === 'COMPLETED') return batch;
      if (Date.now() - started > timeoutMs) {
        throw new Error(
          `batch did not finish in ${timeoutMs}ms: ${JSON.stringify(batch)}`,
        );
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  const rows = async (token: string, jobId: string) =>
    (
      (await get(`/jobs/${jobId}/candidates?sortBy=aiScore&order=desc`, token))
        .body as { data: Row[] }
    ).data;

  it('accepts a bulk request with 202 and reports what was queued', async () => {
    const { token } = await makeOwner();
    const { jobId } = await makePipeline(token, ['A', 'B', 'C']);

    const res = await post(`/jobs/${jobId}/candidates/score-all`, token).expect(
      202,
    );

    const body = res.body as Enqueued;
    expect(body.queued).toBe(3);
    expect(body.batchId).toBeTruthy();

    // Drain before finishing: the queue is shared across tests, so leaving
    // workers in flight lets them mutate the shared fake mid-way through the
    // NEXT test. That was a real intermittent failure, not a hypothetical.
    await waitForBatch(token, jobId, body.batchId);
  });

  it('scores every candidate in the pipeline and completes the batch', async () => {
    const { token } = await makeOwner();
    const { jobId } = await makePipeline(token, ['A', 'B', 'C']);

    const { batchId } = (
      await post(`/jobs/${jobId}/candidates/score-all`, token).expect(202)
    ).body as Enqueued;

    const batch = await waitForBatch(token, jobId, batchId);
    expect(batch.total).toBe(3);
    expect(batch.completed).toBe(3);
    expect(batch.failed).toBe(0);

    const list = await rows(token, jobId);
    expect(list.every((r) => r.aiScore === 70)).toBe(true);
  });

  it('skips already-scored candidates by default', async () => {
    const { token } = await makeOwner();
    const { jobId, ids } = await makePipeline(token, ['A', 'B']);

    // Score A on its own first, with a distinctive score.
    ai.score = 11;
    await post(`/jobs/${jobId}/candidates/${ids.A}/score`, token).expect(201);

    ai.score = 99;
    const { batchId, queued } = (
      await post(`/jobs/${jobId}/candidates/score-all`, token).expect(202)
    ).body as Enqueued;

    expect(queued).toBe(1); // only B
    const batch = await waitForBatch(token, jobId, batchId);
    expect(batch.total).toBe(1);

    const list = await rows(token, jobId);
    const byName = Object.fromEntries(
      list.map((r) => [r.candidate.name, r.aiScore]),
    );
    expect(byName.A).toBe(11); // untouched — not re-spent on
    expect(byName.B).toBe(99);
  });

  it('re-scores everything when rescore=true', async () => {
    const { token } = await makeOwner();
    const { jobId, ids } = await makePipeline(token, ['A', 'B']);

    ai.score = 11;
    await post(`/jobs/${jobId}/candidates/${ids.A}/score`, token).expect(201);

    ai.score = 55;
    const { batchId, queued } = (
      await post(
        `/jobs/${jobId}/candidates/score-all?rescore=true`,
        token,
      ).expect(202)
    ).body as Enqueued;

    expect(queued).toBe(2);
    await waitForBatch(token, jobId, batchId);

    const list = await rows(token, jobId);
    expect(list.every((r) => r.aiScore === 55)).toBe(true);
  });

  it('one failing candidate does not take down the rest of the batch', async () => {
    const { token } = await makeOwner();
    const { jobId } = await makePipeline(token, ['Good1', 'Bad', 'Good2']);
    ai.failForNames = new Set(['Bad']);

    const { batchId } = (
      await post(`/jobs/${jobId}/candidates/score-all`, token).expect(202)
    ).body as Enqueued;

    const batch = await waitForBatch(token, jobId, batchId);
    expect(batch.total).toBe(3);
    expect(batch.completed).toBe(2);
    expect(batch.failed).toBe(1);
    expect(batch.status).toBe('COMPLETED'); // terminal even with failures

    const list = await rows(token, jobId);
    const byName = Object.fromEntries(
      list.map((r) => [r.candidate.name, r.aiScore]),
    );
    expect(byName.Good1).toBe(70);
    expect(byName.Good2).toBe(70);
    expect(byName.Bad).toBeNull();
  });

  it('marks items failed when credits run out mid-batch', async () => {
    const { token, email } = await makeOwner();
    const { jobId } = await makePipeline(token, ['A', 'B', 'C', 'D']);
    await prisma.account.update({
      where: { email },
      data: { aiCreditsUsed: 0, aiCreditLimit: 2 },
    });

    const { batchId } = (
      await post(`/jobs/${jobId}/candidates/score-all`, token).expect(202)
    ).body as Enqueued;

    const batch = await waitForBatch(token, jobId, batchId);
    expect(batch.total).toBe(4);
    expect(batch.completed).toBe(2); // exactly the quota
    expect(batch.failed).toBe(2);
  });

  it('returns a completed empty batch for a pipeline with nothing to score', async () => {
    const { token } = await makeOwner();
    const { jobId } = await makePipeline(token, []);

    const { batchId, queued } = (
      await post(`/jobs/${jobId}/candidates/score-all`, token).expect(202)
    ).body as Enqueued;

    expect(queued).toBe(0);
    const batch = await waitForBatch(token, jobId, batchId);
    expect(batch.total).toBe(0);
    expect(batch.status).toBe('COMPLETED');
  });

  it("refuses another account's job (404) and requires a token (401)", async () => {
    const owner = await makeOwner();
    const stranger = await makeOwner();
    const { jobId } = await makePipeline(owner.token, ['A']);

    await post(`/jobs/${jobId}/candidates/score-all`, stranger.token).expect(
      404,
    );
    await request(app.getHttpServer())
      .post(`/jobs/${jobId}/candidates/score-all`)
      .expect(401);
  });

  it("refuses to read another account's batch (404)", async () => {
    const owner = await makeOwner();
    const stranger = await makeOwner();
    const { jobId } = await makePipeline(owner.token, ['A']);
    const { batchId } = (
      await post(`/jobs/${jobId}/candidates/score-all`, owner.token).expect(202)
    ).body as Enqueued;

    await get(
      `/jobs/${jobId}/scoring-batches/${batchId}`,
      stranger.token,
    ).expect(404);

    await waitForBatch(owner.token, jobId, batchId); // don't leak in-flight work
  });

  it('404s an unknown batch id', async () => {
    const { token } = await makeOwner();
    const { jobId } = await makePipeline(token, ['A']);
    await get(`/jobs/${jobId}/scoring-batches/${MISSING_ID}`, token).expect(
      404,
    );
  });
});
