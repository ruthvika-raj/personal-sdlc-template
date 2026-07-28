import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { MailService } from './../src/mail/mail.service';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaService } from './../src/prisma/prisma.service';

interface UserResponse {
  id: string;
  email: string;
  name: string | null;
  role: string;
  accountId: string;
}
interface LoginResponse {
  accessToken: string;
}

const uniqueEmail = () =>
  `user-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

describe('Users (e2e)', () => {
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

  // Create a verified account and return its id + the owner's access token.
  async function makeOwner(): Promise<{ accountId: string; token: string }> {
    const email = uniqueEmail();
    const signup = await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Users Co', email, password: PASSWORD })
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
    return { accountId, token: (login.body as LoginResponse).accessToken };
  }

  const authPost = (url: string, token: string) =>
    request(app.getHttpServer())
      .post(url)
      .set('Authorization', `Bearer ${token}`);
  const authGet = (url: string, token: string) =>
    request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${token}`);

  it('OWNER adds a user (defaults to MEMBER)', async () => {
    const { accountId, token } = await makeOwner();
    const email = uniqueEmail();
    const res = await authPost(`/accounts/${accountId}/users`, token)
      .send({ email, name: 'Jordan' })
      .expect(201);
    expect(res.body as UserResponse).toMatchObject({
      email,
      name: 'Jordan',
      role: 'MEMBER',
      accountId,
    });
  });

  it("lists an account's users (owner + added member)", async () => {
    const { accountId, token } = await makeOwner();
    const email = uniqueEmail();
    await authPost(`/accounts/${accountId}/users`, token)
      .send({ email })
      .expect(201);

    const res = await authGet(`/accounts/${accountId}/users`, token).expect(
      200,
    );
    const list = res.body as UserResponse[];
    expect(list.some((u) => u.email === email)).toBe(true);
    expect(list.some((u) => u.role === 'OWNER')).toBe(true); // the signup owner
  });

  it('gets a user by id (unprotected route)', async () => {
    const { accountId, token } = await makeOwner();
    const email = uniqueEmail();
    const created = await authPost(`/accounts/${accountId}/users`, token)
      .send({ email })
      .expect(201);
    const id = (created.body as UserResponse).id;

    const res = await request(app.getHttpServer())
      .get(`/users/${id}`)
      .expect(200);
    expect(res.body as UserResponse).toMatchObject({ id, email, accountId });
  });

  it('returns 404 for a missing user', async () => {
    await request(app.getHttpServer()).get(`/users/${MISSING_ID}`).expect(404);
  });

  it('rejects a duplicate user email (409)', async () => {
    const { accountId, token } = await makeOwner();
    const email = uniqueEmail();
    await authPost(`/accounts/${accountId}/users`, token)
      .send({ email })
      .expect(201);
    await authPost(`/accounts/${accountId}/users`, token)
      .send({ email })
      .expect(409);
  });

  it('rejects adding a user with an invalid email (400)', async () => {
    const { accountId, token } = await makeOwner();
    await authPost(`/accounts/${accountId}/users`, token)
      .send({ email: 'not-an-email' })
      .expect(400);
  });

  // --- Phase 6: authorization ---

  it('requires a token to add a user (401)', async () => {
    const { accountId } = await makeOwner();
    await request(app.getHttpServer())
      .post(`/accounts/${accountId}/users`)
      .send({ email: uniqueEmail() })
      .expect(401);
  });

  it('requires a token to list users (401)', async () => {
    const { accountId } = await makeOwner();
    await request(app.getHttpServer())
      .get(`/accounts/${accountId}/users`)
      .expect(401);
  });

  it('a MEMBER cannot add a user (403), but can list', async () => {
    const { accountId, token } = await makeOwner();
    const memberEmail = uniqueEmail();
    // owner creates a member WITH a password so the member can log in
    await authPost(`/accounts/${accountId}/users`, token)
      .send({ email: memberEmail, password: PASSWORD })
      .expect(201);
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: memberEmail, password: PASSWORD })
      .expect(200);
    const memberToken = (login.body as LoginResponse).accessToken;

    await authPost(`/accounts/${accountId}/users`, memberToken)
      .send({ email: uniqueEmail() })
      .expect(403);
    await authGet(`/accounts/${accountId}/users`, memberToken).expect(200);
  });

  it('cannot add a user to another account (403 tenancy)', async () => {
    const a = await makeOwner();
    const b = await makeOwner();
    await authPost(`/accounts/${b.accountId}/users`, a.token)
      .send({ email: uniqueEmail() })
      .expect(403);
  });

  it('cannot list another account’s users (403 tenancy)', async () => {
    const a = await makeOwner();
    const b = await makeOwner();
    await authGet(`/accounts/${b.accountId}/users`, a.token).expect(403);
  });

  it('cascade: deleting an account removes its users', async () => {
    const { accountId, token } = await makeOwner();
    const created = await authPost(`/accounts/${accountId}/users`, token)
      .send({ email: uniqueEmail() })
      .expect(201);
    const userId = (created.body as UserResponse).id;

    await request(app.getHttpServer())
      .delete(`/accounts/${accountId}`)
      .expect(200);
    await request(app.getHttpServer()).get(`/users/${userId}`).expect(404);
  });

  it('signup creates a default OWNER user for the account', async () => {
    const { accountId, token } = await makeOwner();
    const res = await authGet(`/accounts/${accountId}/users`, token).expect(
      200,
    );
    const list = res.body as UserResponse[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ role: 'OWNER', accountId });
  });
});
