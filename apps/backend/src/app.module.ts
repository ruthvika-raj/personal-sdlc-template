import { Module, ValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthModule } from './health/health.module';
import { AccountsModule } from './accounts/accounts.module';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { JobsModule } from './jobs/jobs.module';
import { CandidatesModule } from './candidates/candidates.module';
import { ApplicationsModule } from './applications/applications.module';
import { AiModule } from './ai/ai.module';

@Module({
  imports: [
    // Global default: 100 requests / minute / IP (ttl in ms). Sensitive auth
    // routes tighten this with @Throttle. Exceeding a limit → 429.
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),
    HealthModule,
    AccountsModule,
    UsersModule,
    AuthModule,
    JobsModule,
    CandidatesModule,
    ApplicationsModule,
    AiModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Global validation for every request, applied in tests AND production.
    // whitelist: strip undeclared props; forbidNonWhitelisted: reject unknown props (400);
    // transform: instantiate DTO classes from plain request bodies.
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    },
    // Enforce the throttle limits on every route.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
