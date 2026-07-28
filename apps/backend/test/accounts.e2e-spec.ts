import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { MailService } from './../src/mail/mail.service';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaService } from './../src/prisma/prisma.service';

interface AccountResponse {
  id: string;
  name: string;
  email: string;
  status: string;
  createdAt: string;
  verificationToken?: string;
}

// Unique email per call so tests don't collide on the unique constraint.
const uniqueEmail = () =>
  `acme-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;

describe('Accounts (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sendActivation = jest.fn().mockResolvedValue(undefined);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Don't hit a real SMTP server in tests — stub the mailer.
      .overrideProvider(MailService)
      .useValue({ sendActivation })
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

  it('creates an account, reads it back, and lists it', async () => {
    const name = `Acme ${Date.now()}`;
    const email = uniqueEmail();

    const created = await request(app.getHttpServer())
      .post('/accounts')
      .send({ name, email })
      .expect(201);
    const createdBody = created.body as AccountResponse;
    expect(createdBody).toMatchObject({ name, email });
    expect(createdBody.id).toBeDefined();
    expect(createdBody.createdAt).toBeDefined();

    const id = createdBody.id;

    const one = await request(app.getHttpServer())
      .get(`/accounts/${id}`)
      .expect(200);
    expect(one.body as AccountResponse).toMatchObject({ id, name });

    const list = await request(app.getHttpServer())
      .get('/accounts')
      .expect(200);
    const listBody = list.body as AccountResponse[];
    expect(Array.isArray(listBody)).toBe(true);
    expect(listBody.some((a) => a.id === id)).toBe(true);
  });

  it('rejects creating an account with no name (400)', async () => {
    await request(app.getHttpServer())
      .post('/accounts')
      .send({ email: uniqueEmail() })
      .expect(400);
  });

  it('returns 404 for an unknown account id', async () => {
    await request(app.getHttpServer())
      .get('/accounts/00000000-0000-0000-0000-000000000000')
      .expect(404);
  });

  it('updates an account name (PATCH)', async () => {
    const created = await request(app.getHttpServer())
      .post('/accounts')
      .send({ name: `Old ${Date.now()}`, email: uniqueEmail() })
      .expect(201);
    const id = (created.body as AccountResponse).id;

    const patched = await request(app.getHttpServer())
      .patch(`/accounts/${id}`)
      .send({ name: 'New Name' })
      .expect(200);
    expect((patched.body as AccountResponse).name).toBe('New Name');

    const one = await request(app.getHttpServer())
      .get(`/accounts/${id}`)
      .expect(200);
    expect((one.body as AccountResponse).name).toBe('New Name');
  });

  it('returns 404 when updating an unknown account', async () => {
    await request(app.getHttpServer())
      .patch('/accounts/00000000-0000-0000-0000-000000000000')
      .send({ name: 'X' })
      .expect(404);
  });

  it('deletes an account, then it is gone (404)', async () => {
    const created = await request(app.getHttpServer())
      .post('/accounts')
      .send({ name: `Del ${Date.now()}`, email: uniqueEmail() })
      .expect(201);
    const id = (created.body as AccountResponse).id;

    await request(app.getHttpServer()).delete(`/accounts/${id}`).expect(200);
    await request(app.getHttpServer()).get(`/accounts/${id}`).expect(404);
  });

  it('returns 404 when deleting an unknown account', async () => {
    await request(app.getHttpServer())
      .delete('/accounts/00000000-0000-0000-0000-000000000000')
      .expect(404);
  });

  it('rejects unknown fields in the body (400)', async () => {
    await request(app.getHttpServer())
      .post('/accounts')
      .send({ name: 'Acme', email: uniqueEmail(), isAdmin: true })
      .expect(400);
  });

  // --- Phase 3: signup & verification ---

  it('signup creates a PENDING account, sends mail, and does not leak the token', async () => {
    const email = uniqueEmail();
    const res = await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Signup Co', email, password: 'sup3rsecret!' })
      .expect(201);
    const body = res.body as AccountResponse;
    expect(body).toMatchObject({ name: 'Signup Co', email, status: 'PENDING' });
    expect(body.verificationToken).toBeUndefined(); // never leaked
    expect(sendActivation).toHaveBeenCalledWith(email, expect.any(String));

    // token exists in the DB
    const row = await prisma.account.findUnique({
      where: { email },
      select: { verificationToken: true },
    });
    expect(row?.verificationToken).toBeTruthy();
  });

  it('verifies with a valid token → account becomes ACTIVE', async () => {
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Verify Co', email, password: 'sup3rsecret!' })
      .expect(201);
    const row = await prisma.account.findUnique({
      where: { email },
      select: { verificationToken: true },
    });
    const token = row?.verificationToken as string;

    await request(app.getHttpServer())
      .get(`/accounts/verify?token=${token}`)
      .expect(200);

    const after = await prisma.account.findUnique({
      where: { email },
      select: { status: true, verificationToken: true },
    });
    expect(after?.status).toBe('ACTIVE');
    expect(after?.verificationToken).toBeNull(); // consumed
  });

  it('rejects an invalid verification token (400)', async () => {
    await request(app.getHttpServer())
      .get('/accounts/verify?token=not-a-real-token')
      .expect(400);
  });

  it('rejects an expired verification token (400)', async () => {
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Expired Co', email, password: 'sup3rsecret!' })
      .expect(201);
    // force the token to be expired
    await prisma.account.update({
      where: { email },
      data: { verificationTokenExpiresAt: new Date(Date.now() - 1000) },
    });
    const row = await prisma.account.findUnique({
      where: { email },
      select: { verificationToken: true },
    });
    await request(app.getHttpServer())
      .get(`/accounts/verify?token=${row?.verificationToken as string}`)
      .expect(400);
  });

  it('rejects signup with an invalid email (400)', async () => {
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({
        name: 'Bad Email Co',
        email: 'not-an-email',
        password: 'sup3rsecret!',
      })
      .expect(400);
  });

  it('rejects duplicate signup with the same email (409)', async () => {
    const email = uniqueEmail();
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'First', email, password: 'sup3rsecret!' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/accounts/signup')
      .send({ name: 'Second', email, password: 'sup3rsecret!' })
      .expect(409);
  });
});
