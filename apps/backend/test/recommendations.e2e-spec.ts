import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { MailService } from './../src/mail/mail.service';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaService } from './../src/prisma/prisma.service';
import { AI_PROVIDER, type AiProvider } from './../src/ai/ai.types';

const DIMS = 768;

interface Rec {
  candidateId: string;
  name: string;
  similarity: number;
}
interface RecPage {
  data: Rec[];
}
interface CandidateRes {
  id: string;
  embeddedAt: string | null;
  embeddingModel: string | null;
}

const uniqueEmail = () =>
  `rec-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

/**
 * Deterministic embeddings so ranking assertions mean something.
 *
 * Each "concept" owns one axis. A text containing that concept's keyword gets a
 * 1.0 on its axis; everything else is a small uniform baseline (never a zero
 * vector — cosine distance against all-zeros is undefined). Two texts about the
 * same concept therefore point the same way; different concepts are near
 * orthogonal, so the expected order is true by construction, not by luck.
 */
const CONCEPTS = ['kubernetes', 'design', 'sales'];

function fakeEmbed(text: string): number[] {
  const v = new Array<number>(DIMS).fill(0.01);
  const lower = text.toLowerCase();
  CONCEPTS.forEach((concept, axis) => {
    if (lower.includes(concept)) v[axis] = 1;
  });
  return v;
}

class EmbeddingAiProvider implements AiProvider {
  readonly modelId = 'fake-model-v1';
  readonly embeddingModelId = 'fake-embedding-v1';

  generateJobDescription() {
    return Promise.resolve({ enhancedDescription: 'unused', keywords: [] });
  }
  scoreCandidate() {
    return Promise.resolve({ score: 50, reasoning: 'unused' });
  }
  embed(text: string) {
    return Promise.resolve(fakeEmbed(text));
  }
}

describe('Recommendations / retriever (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const ai = new EmbeddingAiProvider();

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

  async function makeOwner() {
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Rec Co', email, password: PASSWORD })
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

  async function makeCandidate(token: string, name: string, headline: string) {
    const res = await post('/candidates', token)
      .send({ name, email: uniqueEmail(), headline })
      .expect(201);
    return (res.body as { id: string }).id;
  }

  /** Embeddings arrive via the queue, so poll rather than sleep. */
  async function waitForEmbedding(
    token: string,
    candidateId: string,
    timeoutMs = 15000,
  ) {
    const started = Date.now();
    for (;;) {
      const res = await get(`/candidates/${candidateId}`, token).expect(200);
      const body = res.body as CandidateRes;
      if (body.embeddedAt) return body;
      if (Date.now() - started > timeoutMs) {
        throw new Error(`candidate ${candidateId} never got embedded`);
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  async function makeJob(token: string, title: string, description: string) {
    const res = await post('/jobs', token)
      .send({ title, description })
      .expect(201);
    return (res.body as { id: string }).id;
  }

  const names = (p: RecPage) => p.data.map((r) => r.name);

  it('embeds a candidate automatically when it is created', async () => {
    const token = await makeOwner();
    const id = await makeCandidate(token, 'Auto', 'Kubernetes engineer');

    const body = await waitForEmbedding(token, id);
    expect(body.embeddedAt).toBeTruthy();
    expect(body.embeddingModel).toBe('fake-embedding-v1');
  });

  it('ranks candidates by similarity to the job', async () => {
    const token = await makeOwner();
    const infra = await makeCandidate(token, 'Infra Person', 'Kubernetes SRE');
    const designer = await makeCandidate(token, 'Design Person', 'Design lead');
    const seller = await makeCandidate(token, 'Sales Person', 'Sales manager');
    for (const id of [infra, designer, seller]) {
      await waitForEmbedding(token, id);
    }

    const jobId = await makeJob(
      token,
      'Platform Engineer',
      'We need deep kubernetes experience.',
    );

    const page = (
      await get(`/jobs/${jobId}/recommendations`, token).expect(200)
    ).body as RecPage;

    expect(names(page)[0]).toBe('Infra Person');
    expect(page.data[0].similarity).toBeGreaterThan(
      page.data[page.data.length - 1].similarity,
    );
  });

  it('excludes candidates that have no embedding yet', async () => {
    const token = await makeOwner();
    const embedded = await makeCandidate(token, 'Embedded', 'Kubernetes eng');
    await waitForEmbedding(token, embedded);

    // Create one and wipe its embedding to simulate a not-yet-processed row.
    const pending = await makeCandidate(token, 'Pending', 'Kubernetes eng');
    await waitForEmbedding(token, pending);
    await prisma.$executeRaw`
      UPDATE "Candidate"
         SET "embedding" = NULL, "embeddedAt" = NULL
       WHERE "id" = ${pending}
    `;

    const jobId = await makeJob(token, 'Platform', 'kubernetes');
    const page = (
      await get(`/jobs/${jobId}/recommendations`, token).expect(200)
    ).body as RecPage;

    expect(names(page)).toContain('Embedded');
    expect(names(page)).not.toContain('Pending');
  });

  // The highest-risk behaviour in the phase: a nearest-neighbour search is
  // "closest overall" by nature, so tenancy has to be imposed deliberately.
  it("never surfaces another account's candidates", async () => {
    const mine = await makeOwner();
    const theirs = await makeOwner();

    const foreign = await makeCandidate(theirs, 'Foreign Infra', 'Kubernetes');
    await waitForEmbedding(theirs, foreign);
    const own = await makeCandidate(mine, 'My Designer', 'Design lead');
    await waitForEmbedding(mine, own);

    // The job is a perfect match for the OTHER account's candidate.
    const jobId = await makeJob(mine, 'Platform', 'kubernetes kubernetes');
    const page = (await get(`/jobs/${jobId}/recommendations`, mine).expect(200))
      .body as RecPage;

    expect(names(page)).not.toContain('Foreign Infra');
    expect(names(page)).toEqual(['My Designer']);
  });

  it('excludes candidates already in the pipeline by default', async () => {
    const token = await makeOwner();
    const linked = await makeCandidate(token, 'Already Linked', 'Kubernetes');
    const fresh = await makeCandidate(token, 'Not Linked', 'Kubernetes');
    await waitForEmbedding(token, linked);
    await waitForEmbedding(token, fresh);

    const jobId = await makeJob(token, 'Platform', 'kubernetes');
    await post(`/jobs/${jobId}/candidates`, token)
      .send({ candidateId: linked })
      .expect(201);

    const page = (
      await get(`/jobs/${jobId}/recommendations`, token).expect(200)
    ).body as RecPage;
    expect(names(page)).toEqual(['Not Linked']);

    const withLinked = (
      await get(
        `/jobs/${jobId}/recommendations?includeLinked=true`,
        token,
      ).expect(200)
    ).body as RecPage;
    expect(names(withLinked).sort()).toEqual(['Already Linked', 'Not Linked']);
  });

  it('respects limit and validates it', async () => {
    const token = await makeOwner();
    for (const n of ['K1', 'K2', 'K3']) {
      const id = await makeCandidate(token, n, 'Kubernetes engineer');
      await waitForEmbedding(token, id);
    }
    const jobId = await makeJob(token, 'Platform', 'kubernetes');

    const page = (
      await get(`/jobs/${jobId}/recommendations?limit=2`, token).expect(200)
    ).body as RecPage;
    expect(page.data).toHaveLength(2);

    await get(`/jobs/${jobId}/recommendations?limit=0`, token).expect(400);
    await get(`/jobs/${jobId}/recommendations?limit=999`, token).expect(400);
    await get(`/jobs/${jobId}/recommendations?bogus=1`, token).expect(400);
  });

  it('backfills embeddings for existing candidates', async () => {
    const token = await makeOwner();
    const id = await makeCandidate(token, 'Backfill Me', 'Kubernetes eng');
    await waitForEmbedding(token, id);
    await prisma.$executeRaw`
      UPDATE "Candidate"
         SET "embedding" = NULL, "embeddedAt" = NULL
       WHERE "id" = ${id}
    `;

    const res = await post('/candidates/embed-all', token).expect(202);
    expect((res.body as { queued: number }).queued).toBe(1);

    const after = await waitForEmbedding(token, id);
    expect(after.embeddedAt).toBeTruthy();
  });

  it('404s an unknown job and 401s without a token', async () => {
    const token = await makeOwner();
    await get(`/jobs/${MISSING_ID}/recommendations`, token).expect(404);
    const jobId = await makeJob(token, 'Platform', 'kubernetes');
    await request(app.getHttpServer())
      .get(`/jobs/${jobId}/recommendations`)
      .expect(401);
  });
});
