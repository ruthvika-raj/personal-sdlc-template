import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { MailService } from './../src/mail/mail.service';

// This suite deliberately does NOT override the ThrottlerGuard, so it exercises
// the real rate limits. Each e2e file has its own app → its own throttler state.
describe('Rate limiting (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({
        sendActivation: jest.fn().mockResolvedValue(undefined),
        sendPasswordReset: jest.fn().mockResolvedValue(undefined),
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('throttles /auth/login after 5 attempts (429)', async () => {
    const body = { email: 'nobody@example.com', password: 'whatever123' };
    // first 5 are allowed through (they return 401, not 429)
    for (let i = 0; i < 5; i++) {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send(body);
      expect(res.status).not.toBe(429);
    }
    // the 6th within the window is rate-limited
    await request(app.getHttpServer())
      .post('/auth/login')
      .send(body)
      .expect(429);
  });

  it('throttles /auth/forgot-password after 3 attempts (429)', async () => {
    const body = { email: 'nobody2@example.com' };
    for (let i = 0; i < 3; i++) {
      const res = await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send(body);
      expect(res.status).not.toBe(429);
    }
    await request(app.getHttpServer())
      .post('/auth/forgot-password')
      .send(body)
      .expect(429);
  });
});
