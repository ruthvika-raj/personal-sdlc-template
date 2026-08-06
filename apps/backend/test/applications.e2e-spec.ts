import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { MailService } from './../src/mail/mail.service';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaService } from './../src/prisma/prisma.service';
import { AI_PROVIDER } from './../src/ai/ai.types';
import { FakeAiProvider } from './fake-ai.provider';

interface AppRes {
  id: string;
  jobId: string;
  candidateId: string;
  stage: string;
  candidate?: { id: string; name: string };
}

const uniqueEmail = () =>
  `app-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

describe('Applications (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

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
      // Creating a candidate enqueues an embedding (Phase 18), so without this
      // every candidate in this suite would trigger a real, paid API call.
      .overrideProvider(AI_PROVIDER)
      .useValue(new FakeAiProvider())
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
    const signup = await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'App Co', email, password: PASSWORD })
      .expect(201);
    await prisma.account.update({
      where: { email },
      data: { status: 'ACTIVE' },
    });
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    void signup;
    return (login.body as { accessToken: string }).accessToken;
  }

  const auth = (
    m: 'post' | 'get' | 'patch' | 'delete',
    url: string,
    t: string,
  ) => request(app.getHttpServer())[m](url).set('Authorization', `Bearer ${t}`);

  async function createJob(token: string): Promise<string> {
    const res = await auth('post', '/jobs', token)
      .send({ title: 'Engineer' })
      .expect(201);
    return (res.body as { id: string }).id;
  }
  async function createCandidate(token: string): Promise<string> {
    const res = await auth('post', '/candidates', token)
      .send({ name: 'Cand', email: uniqueEmail() })
      .expect(201);
    return (res.body as { id: string }).id;
  }

  it('links a candidate to a job (stage APPLIED, includes candidate)', async () => {
    const token = await makeOwner();
    const jobId = await createJob(token);
    const candidateId = await createCandidate(token);
    const res = await auth('post', `/jobs/${jobId}/candidates`, token)
      .send({ candidateId })
      .expect(201);
    const a = res.body as AppRes;
    expect(a).toMatchObject({ jobId, candidateId, stage: 'APPLIED' });
    expect(a.candidate?.id).toBe(candidateId);
  });

  it("lists a job's candidates with candidate info", async () => {
    const token = await makeOwner();
    const jobId = await createJob(token);
    const candidateId = await createCandidate(token);
    await auth('post', `/jobs/${jobId}/candidates`, token)
      .send({ candidateId })
      .expect(201);
    const res = await auth('get', `/jobs/${jobId}/candidates`, token).expect(
      200,
    );
    const list = (res.body as { data: AppRes[] }).data;
    expect(list.some((a) => a.candidateId === candidateId && a.candidate)).toBe(
      true,
    );
  });

  it('rejects linking the same candidate twice (409)', async () => {
    const token = await makeOwner();
    const jobId = await createJob(token);
    const candidateId = await createCandidate(token);
    await auth('post', `/jobs/${jobId}/candidates`, token)
      .send({ candidateId })
      .expect(201);
    await auth('post', `/jobs/${jobId}/candidates`, token)
      .send({ candidateId })
      .expect(409);
  });

  it('cannot link a candidate from another account (404)', async () => {
    const tokenA = await makeOwner();
    const tokenB = await makeOwner();
    const jobId = await createJob(tokenA);
    const candidateId = await createCandidate(tokenB); // B's candidate
    await auth('post', `/jobs/${jobId}/candidates`, tokenA)
      .send({ candidateId })
      .expect(404);
  });

  it('cannot link to a job in another account (404)', async () => {
    const tokenA = await makeOwner();
    const tokenB = await makeOwner();
    const jobId = await createJob(tokenB); // B's job
    const candidateId = await createCandidate(tokenA);
    await auth('post', `/jobs/${jobId}/candidates`, tokenA)
      .send({ candidateId })
      .expect(404);
  });

  it('returns 404 linking a missing candidate', async () => {
    const token = await makeOwner();
    const jobId = await createJob(token);
    await auth('post', `/jobs/${jobId}/candidates`, token)
      .send({ candidateId: MISSING_ID })
      .expect(404);
  });

  it('moves an application to a new stage', async () => {
    const token = await makeOwner();
    const jobId = await createJob(token);
    const candidateId = await createCandidate(token);
    await auth('post', `/jobs/${jobId}/candidates`, token)
      .send({ candidateId })
      .expect(201);
    const res = await auth(
      'patch',
      `/jobs/${jobId}/candidates/${candidateId}`,
      token,
    )
      .send({ stage: 'SHORTLISTED' })
      .expect(200);
    expect((res.body as AppRes).stage).toBe('SHORTLISTED');
  });

  it('rejects an invalid stage (400)', async () => {
    const token = await makeOwner();
    const jobId = await createJob(token);
    const candidateId = await createCandidate(token);
    await auth('post', `/jobs/${jobId}/candidates`, token)
      .send({ candidateId })
      .expect(201);
    await auth('patch', `/jobs/${jobId}/candidates/${candidateId}`, token)
      .send({ stage: 'NOT_A_STAGE' })
      .expect(400);
  });

  it('unlinks a candidate from a job', async () => {
    const token = await makeOwner();
    const jobId = await createJob(token);
    const candidateId = await createCandidate(token);
    await auth('post', `/jobs/${jobId}/candidates`, token)
      .send({ candidateId })
      .expect(201);
    await auth(
      'delete',
      `/jobs/${jobId}/candidates/${candidateId}`,
      token,
    ).expect(200);
    const res = await auth('get', `/jobs/${jobId}/candidates`, token).expect(
      200,
    );
    expect((res.body as { data: AppRes[] }).data.length).toBe(0);
  });

  it("cannot list another account's job applications (404)", async () => {
    const tokenA = await makeOwner();
    const tokenB = await makeOwner();
    const jobId = await createJob(tokenA);
    await auth('get', `/jobs/${jobId}/candidates`, tokenB).expect(404);
  });

  it('requires a token (401)', async () => {
    await request(app.getHttpServer())
      .get(`/jobs/${MISSING_ID}/candidates`)
      .expect(401);
  });
});
