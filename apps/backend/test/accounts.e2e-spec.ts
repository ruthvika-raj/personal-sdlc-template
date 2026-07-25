import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

interface AccountResponse {
  id: string;
  name: string;
  createdAt: string;
}

describe('Accounts (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates an account, reads it back, and lists it', async () => {
    const name = `Acme ${Date.now()}`;

    // Create
    const created = await request(app.getHttpServer())
      .post('/accounts')
      .send({ name })
      .expect(201);
    const createdBody = created.body as AccountResponse;
    expect(createdBody).toMatchObject({ name });
    expect(createdBody.id).toBeDefined();
    expect(createdBody.createdAt).toBeDefined();

    const id = createdBody.id;

    // Read one
    const one = await request(app.getHttpServer())
      .get(`/accounts/${id}`)
      .expect(200);
    expect(one.body as AccountResponse).toMatchObject({ id, name });

    // List contains it
    const list = await request(app.getHttpServer())
      .get('/accounts')
      .expect(200);
    const listBody = list.body as AccountResponse[];
    expect(Array.isArray(listBody)).toBe(true);
    expect(listBody.some((a) => a.id === id)).toBe(true);
  });

  it('rejects creating an account with no name (400)', async () => {
    await request(app.getHttpServer()).post('/accounts').send({}).expect(400);
  });

  it('returns 404 for an unknown account id', async () => {
    await request(app.getHttpServer())
      .get('/accounts/00000000-0000-0000-0000-000000000000')
      .expect(404);
  });

  it('updates an account name (PATCH)', async () => {
    const created = await request(app.getHttpServer())
      .post('/accounts')
      .send({ name: `Old ${Date.now()}` })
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
      .send({ name: `Del ${Date.now()}` })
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
      .send({ name: 'Acme', isAdmin: true })
      .expect(400);
  });
});
