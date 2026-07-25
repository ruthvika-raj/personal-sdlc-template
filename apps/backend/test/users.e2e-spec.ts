import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { MailService } from './../src/mail/mail.service';

interface AccountResponse {
  id: string;
  email: string;
}
interface UserResponse {
  id: string;
  email: string;
  name: string | null;
  role: string;
  accountId: string;
}

const uniqueEmail = () =>
  `user-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

describe('Users (e2e)', () => {
  let app: INestApplication<App>;
  const sendActivation = jest.fn().mockResolvedValue(undefined);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({ sendActivation })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  // helper: create an account and return its id
  async function makeAccount(): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/accounts')
      .send({ name: 'Users Co', email: uniqueEmail() })
      .expect(201);
    return (res.body as AccountResponse).id;
  }

  it('adds a user under an account (defaults to MEMBER)', async () => {
    const accountId = await makeAccount();
    const email = uniqueEmail();

    const res = await request(app.getHttpServer())
      .post(`/accounts/${accountId}/users`)
      .send({ email, name: 'Jordan' })
      .expect(201);
    const body = res.body as UserResponse;
    expect(body).toMatchObject({
      email,
      name: 'Jordan',
      role: 'MEMBER',
      accountId,
    });
    expect(body.id).toBeDefined();
  });

  it("lists an account's users", async () => {
    const accountId = await makeAccount();
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post(`/accounts/${accountId}/users`)
      .send({ email })
      .expect(201);

    const res = await request(app.getHttpServer())
      .get(`/accounts/${accountId}/users`)
      .expect(200);
    const list = res.body as UserResponse[];
    expect(Array.isArray(list)).toBe(true);
    expect(list.some((u) => u.email === email)).toBe(true);
  });

  it('gets a user by id', async () => {
    const accountId = await makeAccount();
    const email = uniqueEmail();
    const created = await request(app.getHttpServer())
      .post(`/accounts/${accountId}/users`)
      .send({ email })
      .expect(201);
    const id = (created.body as UserResponse).id;

    const res = await request(app.getHttpServer())
      .get(`/users/${id}`)
      .expect(200);
    expect(res.body as UserResponse).toMatchObject({ id, email, accountId });
  });

  it('returns 404 when adding a user under a missing account', async () => {
    await request(app.getHttpServer())
      .post(`/accounts/${MISSING_ID}/users`)
      .send({ email: uniqueEmail() })
      .expect(404);
  });

  it('returns 404 when listing users of a missing account', async () => {
    await request(app.getHttpServer())
      .get(`/accounts/${MISSING_ID}/users`)
      .expect(404);
  });

  it('returns 404 for a missing user', async () => {
    await request(app.getHttpServer()).get(`/users/${MISSING_ID}`).expect(404);
  });

  it('rejects a duplicate user email (409)', async () => {
    const accountId = await makeAccount();
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post(`/accounts/${accountId}/users`)
      .send({ email })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/accounts/${accountId}/users`)
      .send({ email })
      .expect(409);
  });

  it('rejects adding a user with an invalid email (400)', async () => {
    const accountId = await makeAccount();
    await request(app.getHttpServer())
      .post(`/accounts/${accountId}/users`)
      .send({ email: 'not-an-email' })
      .expect(400);
  });

  it('cascade: deleting an account removes its users', async () => {
    const accountId = await makeAccount();
    const created = await request(app.getHttpServer())
      .post(`/accounts/${accountId}/users`)
      .send({ email: uniqueEmail() })
      .expect(201);
    const userId = (created.body as UserResponse).id;

    await request(app.getHttpServer())
      .delete(`/accounts/${accountId}`)
      .expect(200);
    // the user is gone with the account
    await request(app.getHttpServer()).get(`/users/${userId}`).expect(404);
  });

  it('signup creates a default OWNER user for the account', async () => {
    const email = uniqueEmail();
    const signup = await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Owner Co', email, password: 'sup3rsecret!' })
      .expect(201);
    const accountId = (signup.body as AccountResponse).id;

    const res = await request(app.getHttpServer())
      .get(`/accounts/${accountId}/users`)
      .expect(200);
    const list = res.body as UserResponse[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ email, role: 'OWNER', accountId });
  });
});
