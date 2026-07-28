import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { MailService } from './../src/mail/mail.service';
import { PrismaService } from './../src/prisma/prisma.service';

const uniqueEmail = () =>
  `auth-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
const PASSWORD = 'sup3rsecret!';

interface LoginResponse {
  accessToken: string;
  refreshToken: string;
}
interface MeResponse {
  id: string;
  email: string;
  passwordHash?: string;
}

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({ sendActivation: jest.fn().mockResolvedValue(undefined) })
      .compile();
    app = moduleRef.createNestApplication();
    prisma = app.get(PrismaService);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  // signup + (optionally) mark the account ACTIVE; returns the email
  async function signup(active: boolean): Promise<string> {
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Auth Co', email, password: PASSWORD })
      .expect(201);
    if (active) {
      await prisma.account.update({
        where: { email },
        data: { status: 'ACTIVE' },
      });
    }
    return email;
  }

  it('logs in a verified user and returns an access token', async () => {
    const email = await signup(true);
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    expect((res.body as LoginResponse).accessToken).toEqual(expect.any(String));
  });

  it('rejects a wrong password (401)', async () => {
    const email = await signup(true);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: 'wrong-password' })
      .expect(401);
  });

  it('rejects an unknown email (401)', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: uniqueEmail(), password: PASSWORD })
      .expect(401);
  });

  it('rejects login for an unverified (PENDING) account (403)', async () => {
    const email = await signup(false);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(403);
  });

  it('GET /auth/me returns the current user with a valid token', async () => {
    const email = await signup(true);
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const token = (login.body as LoginResponse).accessToken;

    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const body = me.body as MeResponse;
    expect(body.email).toBe(email);
    expect(body.passwordHash).toBeUndefined(); // never leaked
  });

  it('rejects login for a user who has no password set (401)', async () => {
    // signup owner (has password) + verify the account
    const ownerEmail = await signup(true);
    const account = await prisma.account.findUnique({
      where: { email: ownerEmail },
    });
    // owner logs in to get a token (adding users now requires OWNER auth)
    const ownerLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: ownerEmail, password: PASSWORD })
      .expect(200);
    const ownerToken = (ownerLogin.body as LoginResponse).accessToken;

    // add a member WITHOUT a password under the (verified) account
    const memberEmail = uniqueEmail();
    await request(app.getHttpServer())
      .post(`/accounts/${account!.id}/users`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: memberEmail })
      .expect(201);

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: memberEmail, password: PASSWORD })
      .expect(401);
  });

  it('rejects login with a missing password (400)', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: uniqueEmail() })
      .expect(400);
  });

  it('GET /auth/me without a token is 401', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
  });

  it('GET /auth/me with a garbage token is 401', async () => {
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer not-a-real-token')
      .expect(401);
  });

  // --- Phase 7: refresh tokens ---

  async function loginTokens(email: string): Promise<LoginResponse> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return res.body as LoginResponse;
  }

  it('login returns both an access token and a refresh token', async () => {
    const email = await signup(true);
    const body = await loginTokens(email);
    expect(body.accessToken).toEqual(expect.any(String));
    expect(body.refreshToken).toEqual(expect.any(String));
  });

  it('refreshes to a new token pair with a valid refresh token', async () => {
    const email = await signup(true);
    const { refreshToken } = await loginTokens(email);

    const res = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken })
      .expect(200);
    const body = res.body as LoginResponse;
    expect(body.accessToken).toEqual(expect.any(String));
    expect(body.refreshToken).toEqual(expect.any(String));
    expect(body.refreshToken).not.toBe(refreshToken); // rotated
  });

  it('rejects a rotated (reused) refresh token (401)', async () => {
    const email = await signup(true);
    const { refreshToken } = await loginTokens(email);
    // use it once (rotation invalidates the old one)
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken })
      .expect(200);
    // reuse the now-old token
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken })
      .expect(401);
  });

  it('rejects a garbage refresh token (401)', async () => {
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: 'not-a-real-token' })
      .expect(401);
  });

  it('rejects an access token used as a refresh token (401)', async () => {
    const email = await signup(true);
    const { accessToken } = await loginTokens(email);
    // access token is signed with a different secret → refresh must reject it
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: accessToken })
      .expect(401);
  });

  it('logout revokes the refresh token (later refresh is 401)', async () => {
    const email = await signup(true);
    const { accessToken, refreshToken } = await loginTokens(email);

    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken })
      .expect(401);
  });
});
