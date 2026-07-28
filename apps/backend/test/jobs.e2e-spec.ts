import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { MailService } from './../src/mail/mail.service';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaService } from './../src/prisma/prisma.service';

interface JobResponse {
  id: string;
  title: string;
  description: string | null;
  status: string;
  accountId: string;
  createdById: string | null;
}

const uniqueEmail = () =>
  `jobs-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

describe('Jobs (e2e)', () => {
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
      .compile();
    app = moduleRef.createNestApplication();
    prisma = app.get(PrismaService);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  async function makeOwner(): Promise<{ accountId: string; token: string }> {
    const email = uniqueEmail();
    const signup = await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Jobs Co', email, password: PASSWORD })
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
  const get = (url: string, token: string) =>
    request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${token}`);
  const patch = (url: string, token: string) =>
    request(app.getHttpServer())
      .patch(url)
      .set('Authorization', `Bearer ${token}`);

  async function createJob(
    token: string,
    title = 'Engineer',
  ): Promise<JobResponse> {
    const res = await post('/jobs', token).send({ title }).expect(201);
    return res.body as JobResponse;
  }

  it('creates a job as DRAFT owned by the account and creator', async () => {
    const { accountId, token } = await makeOwner();
    const res = await post('/jobs', token)
      .send({ title: 'Senior Engineer', description: 'Build things' })
      .expect(201);
    const job = res.body as JobResponse;
    expect(job).toMatchObject({
      title: 'Senior Engineer',
      description: 'Build things',
      status: 'DRAFT',
      accountId,
    });
    expect(job.createdById).toEqual(expect.any(String));
  });

  it("lists the account's jobs", async () => {
    const { token } = await makeOwner();
    const job = await createJob(token, 'Designer');
    const res = await get('/jobs', token).expect(200);
    const list = res.body as JobResponse[];
    expect(list.some((j) => j.id === job.id)).toBe(true);
  });

  it('gets a job by id', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);
    const res = await get(`/jobs/${job.id}`, token).expect(200);
    expect((res.body as JobResponse).id).toBe(job.id);
  });

  it('cannot get another account’s job (404)', async () => {
    const a = await makeOwner();
    const b = await makeOwner();
    const job = await createJob(a.token);
    await get(`/jobs/${job.id}`, b.token).expect(404);
  });

  it('returns 404 for a missing job', async () => {
    const { token } = await makeOwner();
    await get(`/jobs/${MISSING_ID}`, token).expect(404);
  });

  it('cannot mutate another account’s job (404)', async () => {
    const a = await makeOwner();
    const b = await makeOwner();
    const job = await createJob(a.token);
    // B may not update or publish A's job
    await patch(`/jobs/${job.id}`, b.token)
      .send({ title: 'Hijacked' })
      .expect(404);
    await post(`/jobs/${job.id}/publish`, b.token).expect(404);
  });

  it('updates a job', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);
    const res = await patch(`/jobs/${job.id}`, token)
      .send({ title: 'Updated Title' })
      .expect(200);
    expect((res.body as JobResponse).title).toBe('Updated Title');
  });

  it('publishes a DRAFT job (→ PUBLISHED)', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);
    const res = await post(`/jobs/${job.id}/publish`, token).expect(200);
    expect((res.body as JobResponse).status).toBe('PUBLISHED');
  });

  it('rejects publishing an already-published job (400)', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);
    await post(`/jobs/${job.id}/publish`, token).expect(200);
    await post(`/jobs/${job.id}/publish`, token).expect(400);
  });

  it('archives a job (→ ARCHIVED) and rejects publishing it (400)', async () => {
    const { token } = await makeOwner();
    const job = await createJob(token);
    const archived = await post(`/jobs/${job.id}/archive`, token).expect(200);
    expect((archived.body as JobResponse).status).toBe('ARCHIVED');
    await post(`/jobs/${job.id}/publish`, token).expect(400);
  });

  it('requires a token to create a job (401)', async () => {
    await request(app.getHttpServer())
      .post('/jobs')
      .send({ title: 'X' })
      .expect(401);
  });

  it('requires a token to list jobs (401)', async () => {
    await request(app.getHttpServer()).get('/jobs').expect(401);
  });

  it('rejects creating a job with no title (400)', async () => {
    const { token } = await makeOwner();
    await post('/jobs', token).send({ description: 'no title' }).expect(400);
  });
});
