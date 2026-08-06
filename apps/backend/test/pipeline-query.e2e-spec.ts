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

interface PipelineRow {
  candidateId: string;
  stage: string;
  aiScore: number | null;
  candidate: { name: string };
}

// The new paginated envelope this phase introduces.
interface Page {
  data: PipelineRow[];
  total: number;
  limit: number;
  offset: number;
}

const uniqueEmail = () =>
  `pq-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

// Scores are set by driving the real scoring endpoint with a scripted fake,
// not by hand-writing DB rows — so the fixture exercises the same path a real
// score takes.
class ScriptedAiProvider implements AiProvider {
  readonly modelId = 'fake-model-v1';
  readonly embeddingModelId = 'fake-embedding-v1';
  nextScore = 50;

  generateJobDescription() {
    return Promise.resolve({ enhancedDescription: 'unused', keywords: [] });
  }
  // Unused here, but candidate creation enqueues one (Phase 18).
  embed() {
    return Promise.resolve(new Array<number>(EMBEDDING_DIMS).fill(0.01));
  }
  scoreCandidate() {
    return Promise.resolve({
      score: this.nextScore,
      reasoning: `scored ${this.nextScore}`,
    });
  }
}

describe('Pipeline querying (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const ai = new ScriptedAiProvider();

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

  async function makeOwner(): Promise<string> {
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'PQ Co', email, password: PASSWORD })
      .expect(201);
    await prisma.account.update({
      where: { email },
      data: { status: 'ACTIVE' },
    });
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return (login.body as { accessToken: string }).accessToken;
  }

  const post = (url: string, token: string) =>
    request(app.getHttpServer())
      .post(url)
      .set('Authorization', `Bearer ${token}`);
  const get = (url: string, token: string) =>
    request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${token}`);
  const patch = (url: string, token: string) =>
    request(app.getHttpServer())
      .patch(url)
      .set('Authorization', `Bearer ${token}`);

  async function addCandidate(token: string, jobId: string, name: string) {
    const candidate = (
      await post('/candidates', token)
        .send({ name, email: uniqueEmail() })
        .expect(201)
    ).body as { id: string };
    await post(`/jobs/${jobId}/candidates`, token)
      .send({ candidateId: candidate.id })
      .expect(201);
    return candidate.id;
  }

  async function score(
    token: string,
    jobId: string,
    candidateId: string,
    value: number,
  ) {
    ai.nextScore = value;
    await post(`/jobs/${jobId}/candidates/${candidateId}/score`, token).expect(
      201,
    );
  }

  /**
   * A pipeline of 4: scores 90, 50, 10 and one deliberately UNSCORED.
   * The unscored row is the interesting one — it must never outrank 90.
   */
  async function makePipeline(token: string) {
    const jobId = (
      (await post('/jobs', token).send({ title: 'Engineer' }).expect(201))
        .body as { id: string }
    ).id;

    const high = await addCandidate(token, jobId, 'High Scorer');
    const mid = await addCandidate(token, jobId, 'Mid Scorer');
    const low = await addCandidate(token, jobId, 'Low Scorer');
    const unscored = await addCandidate(token, jobId, 'Never Scored');

    await score(token, jobId, high, 90);
    await score(token, jobId, mid, 50);
    await score(token, jobId, low, 10);

    return { jobId, high, mid, low, unscored };
  }

  const names = (p: Page) => p.data.map((r) => r.candidate.name);

  it('returns a paginated envelope with sensible defaults', async () => {
    const token = await makeOwner();
    const { jobId } = await makePipeline(token);

    const page = (await get(`/jobs/${jobId}/candidates`, token).expect(200))
      .body as Page;

    expect(Array.isArray(page.data)).toBe(true);
    expect(page.total).toBe(4);
    expect(page.limit).toBe(20);
    expect(page.offset).toBe(0);
    expect(page.data).toHaveLength(4);
  });

  it('sorts by aiScore descending with unscored candidates last', async () => {
    const token = await makeOwner();
    const { jobId } = await makePipeline(token);

    const page = (
      await get(
        `/jobs/${jobId}/candidates?sortBy=aiScore&order=desc`,
        token,
      ).expect(200)
    ).body as Page;

    expect(names(page)).toEqual([
      'High Scorer',
      'Mid Scorer',
      'Low Scorer',
      'Never Scored',
    ]);
  });

  it('sorts by aiScore ascending with unscored candidates STILL last', async () => {
    const token = await makeOwner();
    const { jobId } = await makePipeline(token);

    const page = (
      await get(
        `/jobs/${jobId}/candidates?sortBy=aiScore&order=asc`,
        token,
      ).expect(200)
    ).body as Page;

    // An unscored candidate is unknown, not bad — it must not lead the list.
    expect(names(page)).toEqual([
      'Low Scorer',
      'Mid Scorer',
      'High Scorer',
      'Never Scored',
    ]);
  });

  it('filters by stage', async () => {
    const token = await makeOwner();
    const { jobId, high } = await makePipeline(token);
    await patch(`/jobs/${jobId}/candidates/${high}`, token)
      .send({ stage: 'INTERVIEW' })
      .expect(200);

    const page = (
      await get(`/jobs/${jobId}/candidates?stage=INTERVIEW`, token).expect(200)
    ).body as Page;

    expect(page.total).toBe(1);
    expect(names(page)).toEqual(['High Scorer']);
  });

  it('filters by minScore inclusively and excludes unscored rows', async () => {
    const token = await makeOwner();
    const { jobId } = await makePipeline(token);

    const page = (
      await get(
        `/jobs/${jobId}/candidates?minScore=50&sortBy=aiScore`,
        token,
      ).expect(200)
    ).body as Page;

    // 50 is included (inclusive boundary); 10 and the unscored row are not.
    expect(page.total).toBe(2);
    expect(names(page).sort()).toEqual(['High Scorer', 'Mid Scorer']);
  });

  it('filters to scored candidates only', async () => {
    const token = await makeOwner();
    const { jobId } = await makePipeline(token);

    const page = (
      await get(`/jobs/${jobId}/candidates?scored=true`, token).expect(200)
    ).body as Page;

    expect(page.total).toBe(3);
    expect(names(page)).not.toContain('Never Scored');
  });

  it('filters to unscored candidates only', async () => {
    const token = await makeOwner();
    const { jobId } = await makePipeline(token);

    const page = (
      await get(`/jobs/${jobId}/candidates?scored=false`, token).expect(200)
    ).body as Page;

    expect(page.total).toBe(1);
    expect(names(page)).toEqual(['Never Scored']);
  });

  it('paginates while total stays the unpaginated count', async () => {
    const token = await makeOwner();
    const { jobId } = await makePipeline(token);

    const first = (
      await get(
        `/jobs/${jobId}/candidates?sortBy=aiScore&order=desc&limit=2&offset=0`,
        token,
      ).expect(200)
    ).body as Page;
    expect(first.total).toBe(4); // not 2 — total ignores paging
    expect(names(first)).toEqual(['High Scorer', 'Mid Scorer']);

    const second = (
      await get(
        `/jobs/${jobId}/candidates?sortBy=aiScore&order=desc&limit=2&offset=2`,
        token,
      ).expect(200)
    ).body as Page;
    expect(second.total).toBe(4);
    expect(names(second)).toEqual(['Low Scorer', 'Never Scored']);
  });

  it('combines a filter, a sort and a page', async () => {
    const token = await makeOwner();
    const { jobId } = await makePipeline(token);

    const page = (
      await get(
        `/jobs/${jobId}/candidates?scored=true&sortBy=aiScore&order=asc&limit=1&offset=1`,
        token,
      ).expect(200)
    ).body as Page;

    expect(page.total).toBe(3); // 3 scored rows match the filter
    expect(names(page)).toEqual(['Mid Scorer']); // 10, [50], 90
  });

  it('returns an empty page past the end without erroring', async () => {
    const token = await makeOwner();
    const { jobId } = await makePipeline(token);

    const page = (
      await get(`/jobs/${jobId}/candidates?offset=99`, token).expect(200)
    ).body as Page;

    expect(page.data).toEqual([]);
    expect(page.total).toBe(4);
  });

  describe('validation', () => {
    it.each([
      ['sortBy=nope', 'unknown sort field'],
      ['order=sideways', 'invalid order'],
      ['limit=0', 'limit below minimum'],
      ['limit=101', 'limit above maximum'],
      ['limit=abc', 'non-numeric limit'],
      ['offset=-1', 'negative offset'],
      ['minScore=101', 'minScore above range'],
      ['minScore=-1', 'negative minScore'],
      ['stage=NOPE', 'unknown stage'],
      ['sortby=aiScore', 'misspelled param name'],
      ['nonsense=1', 'unknown param'],
    ])('rejects ?%s (400) — %s', async (query) => {
      const token = await makeOwner();
      const { jobId } = await makePipeline(token);
      await get(`/jobs/${jobId}/candidates?${query}`, token).expect(400);
    });
  });

  it("still refuses another account's job (404)", async () => {
    const owner = await makeOwner();
    const stranger = await makeOwner();
    const { jobId } = await makePipeline(owner);
    await get(`/jobs/${jobId}/candidates?sortBy=aiScore`, stranger).expect(404);
  });

  it('still 404s an unknown job and 401s without a token', async () => {
    const token = await makeOwner();
    await get(`/jobs/${MISSING_ID}/candidates`, token).expect(404);
    const { jobId } = await makePipeline(token);
    await request(app.getHttpServer())
      .get(`/jobs/${jobId}/candidates`)
      .expect(401);
  });
});
