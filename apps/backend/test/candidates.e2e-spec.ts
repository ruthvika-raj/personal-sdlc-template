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

interface CandidateResponse {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  headline: string | null;
  skills: string[];
  accountId: string;
  createdById: string | null;
}

const uniqueEmail = () =>
  `cand-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

describe('Candidates (e2e)', () => {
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

  async function makeOwner(): Promise<{ accountId: string; token: string }> {
    const email = uniqueEmail();
    const signup = await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Cand Co', email, password: PASSWORD })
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
  const del = (url: string, token: string) =>
    request(app.getHttpServer())
      .delete(url)
      .set('Authorization', `Bearer ${token}`);

  it('creates a candidate with skills, owned by the account', async () => {
    const { accountId, token } = await makeOwner();
    const email = uniqueEmail();
    const res = await post('/candidates', token)
      .send({ name: 'Jane Doe', email, headline: 'SWE', skills: ['Go', 'SQL'] })
      .expect(201);
    const c = res.body as CandidateResponse;
    expect(c).toMatchObject({ name: 'Jane Doe', email, accountId });
    expect(c.skills).toEqual(['Go', 'SQL']);
    expect(c.createdById).toEqual(expect.any(String));
  });

  it('rejects a duplicate email within the same account (409)', async () => {
    const { token } = await makeOwner();
    const email = uniqueEmail();
    await post('/candidates', token).send({ name: 'A', email }).expect(201);
    await post('/candidates', token).send({ name: 'B', email }).expect(409);
  });

  it('allows the same email in a different account (201)', async () => {
    const a = await makeOwner();
    const b = await makeOwner();
    const email = uniqueEmail();
    await post('/candidates', a.token).send({ name: 'A', email }).expect(201);
    await post('/candidates', b.token).send({ name: 'B', email }).expect(201);
  });

  it("lists the account's candidates", async () => {
    const { token } = await makeOwner();
    const email = uniqueEmail();
    const created = await post('/candidates', token)
      .send({ name: 'Listed', email })
      .expect(201);
    const id = (created.body as CandidateResponse).id;
    const res = await get('/candidates', token).expect(200);
    expect((res.body as CandidateResponse[]).some((c) => c.id === id)).toBe(
      true,
    );
  });

  it('gets a candidate by id', async () => {
    const { token } = await makeOwner();
    const created = await post('/candidates', token)
      .send({ name: 'Get', email: uniqueEmail() })
      .expect(201);
    const id = (created.body as CandidateResponse).id;
    await get(`/candidates/${id}`, token).expect(200);
  });

  it('cannot get another account’s candidate (404)', async () => {
    const a = await makeOwner();
    const b = await makeOwner();
    const created = await post('/candidates', a.token)
      .send({ name: 'A', email: uniqueEmail() })
      .expect(201);
    const id = (created.body as CandidateResponse).id;
    await get(`/candidates/${id}`, b.token).expect(404);
  });

  it('returns 404 for a missing candidate', async () => {
    const { token } = await makeOwner();
    await get(`/candidates/${MISSING_ID}`, token).expect(404);
  });

  it('updates a candidate', async () => {
    const { token } = await makeOwner();
    const created = await post('/candidates', token)
      .send({ name: 'Old', email: uniqueEmail() })
      .expect(201);
    const id = (created.body as CandidateResponse).id;
    const res = await patch(`/candidates/${id}`, token)
      .send({ headline: 'Staff Engineer' })
      .expect(200);
    expect((res.body as CandidateResponse).headline).toBe('Staff Engineer');
  });

  it('rejects updating email to one already used in the account (409)', async () => {
    const { token } = await makeOwner();
    const emailA = uniqueEmail();
    const emailB = uniqueEmail();
    await post('/candidates', token)
      .send({ name: 'A', email: emailA })
      .expect(201);
    const b = await post('/candidates', token)
      .send({ name: 'B', email: emailB })
      .expect(201);
    const idB = (b.body as CandidateResponse).id;
    await patch(`/candidates/${idB}`, token)
      .send({ email: emailA })
      .expect(409);
  });

  it('deletes a candidate, then it is gone (404)', async () => {
    const { token } = await makeOwner();
    const created = await post('/candidates', token)
      .send({ name: 'Del', email: uniqueEmail() })
      .expect(201);
    const id = (created.body as CandidateResponse).id;
    await del(`/candidates/${id}`, token).expect(200);
    await get(`/candidates/${id}`, token).expect(404);
  });

  it('cannot delete another account’s candidate (404)', async () => {
    const a = await makeOwner();
    const b = await makeOwner();
    const created = await post('/candidates', a.token)
      .send({ name: 'A', email: uniqueEmail() })
      .expect(201);
    const id = (created.body as CandidateResponse).id;
    await del(`/candidates/${id}`, b.token).expect(404);
  });

  it('requires a token to create a candidate (401)', async () => {
    await request(app.getHttpServer())
      .post('/candidates')
      .send({ name: 'X', email: uniqueEmail() })
      .expect(401);
  });

  it('rejects an invalid email (400)', async () => {
    const { token } = await makeOwner();
    await post('/candidates', token)
      .send({ name: 'Bad', email: 'not-an-email' })
      .expect(400);
  });
});
